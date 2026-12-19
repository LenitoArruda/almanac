import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.constants.js';
import type {
  ApiKeyLookup,
  ApiKeyRecord,
  ApiKeysStore,
  CreateApiKeyResult,
} from './api-keys.types.js';

type ApiKeyRow = {
  id: string;
  account_id: string;
  name: string;
  hint: string;
  created_at: Date;
  last_used_at: Date | null;
  expires_at: Date | null;
  revoked_at: Date | null;
};

const COLUMNS =
  'id, account_id, name, hint, created_at, last_used_at, expires_at, revoked_at';

function toRecord(row: ApiKeyRow): ApiKeyRecord {
  return {
    id: row.id,
    accountId: row.account_id,
    name: row.name,
    hint: row.hint,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505'
  );
}

@Injectable()
export class ApiKeysRepository implements ApiKeysStore {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async create(
    input: Parameters<ApiKeysStore['create']>[0],
  ): Promise<CreateApiKeyResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Serializes concurrent creations of the same account, so the limit cannot be raced.
      await client.query('SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE', [
        input.accountId,
      ]);
      const active = await client.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM api_keys
         WHERE account_id = $1 AND revoked_at IS NULL
           AND (expires_at IS NULL OR expires_at > $2)`,
        [input.accountId, input.now],
      );
      if ((active.rows[0]?.n ?? 0) >= input.maxActive) {
        await client.query('ROLLBACK');
        return { status: 'limit_reached' };
      }
      const taken = await client.query(
        `SELECT 1 FROM api_keys
         WHERE account_id = $1 AND name_normalized = $2 AND revoked_at IS NULL`,
        [input.accountId, input.nameNormalized],
      );
      if ((taken.rowCount ?? 0) > 0) {
        await client.query('ROLLBACK');
        return { status: 'name_taken' };
      }
      const inserted = await client.query<ApiKeyRow>(
        `INSERT INTO api_keys
           (id, account_id, name, name_normalized, key_hash, hint, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING ${COLUMNS}`,
        [
          input.id,
          input.accountId,
          input.name,
          input.nameNormalized,
          input.keyHash,
          input.hint,
          input.expiresAt,
        ],
      );
      await client.query('COMMIT');
      return {
        status: 'created',
        record: toRecord(inserted.rows[0] as ApiKeyRow),
      };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      if (isUniqueViolation(error)) return { status: 'name_taken' };
      throw error;
    } finally {
      client.release();
    }
  }

  async listByAccount(accountId: string): Promise<ApiKeyRecord[]> {
    const result = await this.pool.query<ApiKeyRow>(
      `SELECT ${COLUMNS} FROM api_keys WHERE account_id = $1
       ORDER BY created_at DESC, id`,
      [accountId],
    );
    return result.rows.map(toRecord);
  }

  async findByHash(keyHash: string): Promise<ApiKeyLookup | null> {
    const result = await this.pool.query<
      ApiKeyRow & { email: string; rag_namespace: string }
    >(
      `SELECT k.id, k.account_id, k.name, k.hint, k.created_at, k.last_used_at,
              k.expires_at, k.revoked_at, a.email, a.rag_namespace
       FROM api_keys k JOIN accounts a ON a.id = k.account_id
       WHERE k.key_hash = $1`,
      [keyHash],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      ...toRecord(row),
      account: {
        id: row.account_id,
        email: row.email,
        ragNamespace: row.rag_namespace,
      },
    };
  }

  async revoke(accountId: string, id: string, at: Date): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE api_keys SET revoked_at = COALESCE(revoked_at, $3)
       WHERE id = $1 AND account_id = $2`,
      [id, accountId, at],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async touch(id: string, at: Date): Promise<void> {
    await this.pool.query(
      'UPDATE api_keys SET last_used_at = $2 WHERE id = $1',
      [id, at],
    );
  }
}
