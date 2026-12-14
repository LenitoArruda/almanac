import type { Pool } from 'pg';
import type { CacheLayer, CacheScope } from './cache.types.js';

/** Durable layer: survives Redis and API restarts. */
export class PostgresCacheLayer implements CacheLayer {
  readonly name = 'postgres' as const;

  constructor(private readonly pool: Pool) {}

  isAvailable(): boolean {
    return true;
  }

  async get(scope: CacheScope, key: string): Promise<string | null> {
    const result = await this.pool.query<{ value: string }>(
      `UPDATE cache_entries SET hits = hits + 1
       WHERE scope = $1 AND key = $2 AND expires_at > now()
       RETURNING value`,
      [scope, key],
    );
    return result.rows[0]?.value ?? null;
  }

  async set(
    scope: CacheScope,
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<void> {
    await this.pool.query(
      `INSERT INTO cache_entries (scope, key, value, created_at, expires_at, hits)
       VALUES ($1, $2, $3, now(), now() + make_interval(secs => $4), 0)
       ON CONFLICT (scope, key) DO UPDATE
         SET value = EXCLUDED.value, created_at = now(),
             expires_at = EXCLUDED.expires_at, hits = 0`,
      [scope, key, value, ttlSeconds],
    );
  }

  async clear(scope?: CacheScope): Promise<number> {
    const result = scope
      ? await this.pool.query('DELETE FROM cache_entries WHERE scope = $1', [
          scope,
        ])
      : await this.pool.query('DELETE FROM cache_entries');
    return result.rowCount ?? 0;
  }

  async size(): Promise<number | null> {
    const result = await this.pool.query<{ count: string }>(
      'SELECT count(*) FROM cache_entries WHERE expires_at > now()',
    );
    return Number(result.rows[0]?.count ?? 0);
  }

  /** Housekeeping: drops expired rows. */
  async deleteExpired(): Promise<number> {
    const result = await this.pool.query(
      'DELETE FROM cache_entries WHERE expires_at <= now()',
    );
    return result.rowCount ?? 0;
  }
}
