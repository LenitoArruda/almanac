import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.constants.js';

export type MemoryFact = {
  key: string;
  value: string;
  updatedAt: string;
};

type FactRow = {
  key: string;
  value: string;
  updated_at: Date;
};

export type SaveFactResult =
  { saved: true; replaced: boolean } | { saved: false; reason: 'limit' };

/** Long-term (hard) memory facts: one key/value store per agent (spec 012). */
export interface AgentMemoryStore {
  list(agentId: string): Promise<MemoryFact[]>;
  get(agentId: string, key: string): Promise<MemoryFact | null>;
  save(
    agentId: string,
    key: string,
    value: string,
    maxKeys: number,
  ): Promise<SaveFactResult>;
  remove(agentId: string, key: string): Promise<boolean>;
}

function toFact(row: FactRow): MemoryFact {
  return {
    key: row.key,
    value: row.value,
    updatedAt: row.updated_at.toISOString(),
  };
}

@Injectable()
export class AgentMemoryRepository implements AgentMemoryStore {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /** Most recently updated first; ties broken by key for a stable order. */
  async list(agentId: string): Promise<MemoryFact[]> {
    const result = await this.pool.query<FactRow>(
      `
        SELECT key, value, updated_at
        FROM agent_memory_facts
        WHERE agent_id = $1
        ORDER BY updated_at DESC, key ASC
      `,
      [agentId],
    );
    return result.rows.map(toFact);
  }

  async get(agentId: string, key: string): Promise<MemoryFact | null> {
    const result = await this.pool.query<FactRow>(
      `
        SELECT key, value, updated_at
        FROM agent_memory_facts
        WHERE agent_id = $1 AND key = $2
      `,
      [agentId, key],
    );
    const row = result.rows[0];
    return row ? toFact(row) : null;
  }

  /**
   * Upserts a fact. A new key is refused once the agent holds `maxKeys`
   * distinct keys; the check and the write run under a per-agent advisory
   * lock so simultaneous runs can never exceed the limit.
   */
  async save(
    agentId: string,
    key: string,
    value: string,
    maxKeys: number,
  ): Promise<SaveFactResult> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
        [agentId],
      );
      const existing = await client.query(
        'SELECT 1 FROM agent_memory_facts WHERE agent_id = $1 AND key = $2',
        [agentId, key],
      );
      const replaced = (existing.rowCount ?? 0) > 0;
      if (!replaced) {
        const count = await client.query<{ total: string }>(
          'SELECT COUNT(*) AS total FROM agent_memory_facts WHERE agent_id = $1',
          [agentId],
        );
        if (Number(count.rows[0]?.total ?? 0) >= maxKeys) {
          await client.query('ROLLBACK');
          return { saved: false, reason: 'limit' };
        }
      }
      await client.query(
        `
          INSERT INTO agent_memory_facts (agent_id, key, value, updated_at)
          VALUES ($1, $2, $3, NOW())
          ON CONFLICT (agent_id, key)
          DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()
        `,
        [agentId, key, value],
      );
      await client.query('COMMIT');
      return { saved: true, replaced };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  /** Returns whether a fact existed; deleting a missing key is not an error. */
  async remove(agentId: string, key: string): Promise<boolean> {
    const result = await this.pool.query(
      'DELETE FROM agent_memory_facts WHERE agent_id = $1 AND key = $2',
      [agentId, key],
    );
    return (result.rowCount ?? 0) > 0;
  }
}
