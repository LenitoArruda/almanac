import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PG_POOL } from '../database/database.constants.js';
import type {
  AuditEntry,
  AuditKind,
  AuditOutcome,
  ChunkRecord,
  Memory,
  MemoryCategory,
  MemoryOrigin,
  PersonalAiStore,
} from './personal-ai.types.js';

type MemoryRow = {
  id: string;
  category: MemoryCategory;
  content: string;
  origin: MemoryOrigin;
  created_at: Date;
  updated_at: Date;
};
type ChunkRow = {
  id: string;
  title: string;
  source: string;
  position: number;
  text: string;
  created_at: Date;
};

const toMemory = (row: MemoryRow): Memory => ({
  id: row.id,
  category: row.category,
  content: row.content,
  origin: row.origin,
  createdAt: row.created_at.toISOString(),
  updatedAt: row.updated_at.toISOString(),
});
const toChunk = (row: ChunkRow): ChunkRecord => ({
  id: row.id,
  title: row.title,
  source: row.source,
  position: row.position,
  text: row.text,
  createdAt: row.created_at.toISOString(),
});

/** Escapes `%`, `_` and `\` so user text is a literal inside LIKE. */
const likeEscape = (text: string) => text.replace(/[\\%_]/g, (c) => `\\${c}`);

@Injectable()
export class PgPersonalAiStore implements PersonalAiStore {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async listMemories(accountId: string): Promise<Memory[]> {
    const { rows } = await this.pool.query<MemoryRow>(
      'SELECT * FROM personal_ai_memories WHERE account_id = $1 ORDER BY updated_at DESC',
      [accountId],
    );
    return rows.map(toMemory);
  }

  async addMemory(
    accountId: string,
    input: { category: MemoryCategory; content: string; origin: MemoryOrigin },
  ): Promise<Memory> {
    const { rows } = await this.pool.query<MemoryRow>(
      `INSERT INTO personal_ai_memories (id, account_id, category, content, origin)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [randomUUID(), accountId, input.category, input.content, input.origin],
    );
    return toMemory(rows[0] as MemoryRow);
  }

  async updateMemory(accountId: string, id: string, content: string) {
    const { rows } = await this.pool.query<MemoryRow>(
      `UPDATE personal_ai_memories SET content = $3, updated_at = NOW()
       WHERE id = $2 AND account_id = $1 RETURNING *`,
      [accountId, id, content],
    );
    return rows[0] ? toMemory(rows[0]) : null;
  }

  async deleteMemory(accountId: string, id: string) {
    const result = await this.pool.query(
      'DELETE FROM personal_ai_memories WHERE id = $2 AND account_id = $1',
      [accountId, id],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async addChunks(
    accountId: string,
    chunks: { title: string; source: string; position: number; text: string }[],
  ): Promise<ChunkRecord[]> {
    const created: ChunkRecord[] = [];
    for (const chunk of chunks) {
      const { rows } = await this.pool.query<ChunkRow>(
        `INSERT INTO personal_ai_chunks (id, account_id, title, source, position, text)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [
          randomUUID(),
          accountId,
          chunk.title,
          chunk.source,
          chunk.position,
          chunk.text,
        ],
      );
      created.push(toChunk(rows[0] as ChunkRow));
    }
    return created;
  }

  async listChunks(accountId: string) {
    const { rows } = await this.pool.query<ChunkRow>(
      'SELECT * FROM personal_ai_chunks WHERE account_id = $1 ORDER BY created_at, position',
      [accountId],
    );
    return rows.map(toChunk);
  }

  async deleteChunksByTitle(accountId: string, title: string) {
    const { rows } = await this.pool.query<{ id: string }>(
      'DELETE FROM personal_ai_chunks WHERE account_id = $1 AND lower(title) = lower($2) RETURNING id',
      [accountId, title],
    );
    return rows.map((row) => row.id);
  }

  async searchChunksByText(accountId: string, query: string, limit: number) {
    const words = query
      .toLowerCase()
      .split(/\W+/)
      .filter((word) => word.length > 2)
      .slice(0, 8);
    if (words.length === 0) return [];
    const { rows } = await this.pool.query<ChunkRow>(
      `SELECT * FROM personal_ai_chunks
       WHERE account_id = $1 AND (${words
         .map((_, i) => `lower(text) LIKE $${i + 2} ESCAPE '\\'`)
         .join(' OR ')})
       ORDER BY created_at DESC LIMIT ${Math.max(1, Math.floor(limit))}`,
      [accountId, ...words.map((word) => `%${likeEscape(word)}%`)],
    );
    return rows.map(toChunk);
  }

  async addAudit(
    accountId: string,
    entry: { kind: AuditKind; outcome: AuditOutcome; summary: string },
  ) {
    await this.pool.query(
      `INSERT INTO personal_ai_audit (id, account_id, kind, outcome, summary)
       VALUES ($1, $2, $3, $4, $5)`,
      [randomUUID(), accountId, entry.kind, entry.outcome, entry.summary],
    );
  }

  async listAudit(accountId: string, limit: number): Promise<AuditEntry[]> {
    const { rows } = await this.pool.query<{
      id: string;
      kind: AuditKind;
      outcome: AuditOutcome;
      summary: string;
      created_at: Date;
    }>(
      'SELECT * FROM personal_ai_audit WHERE account_id = $1 ORDER BY created_at DESC LIMIT $2',
      [accountId, limit],
    );
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      outcome: row.outcome,
      summary: row.summary,
      createdAt: row.created_at.toISOString(),
    }));
  }

  async bumpSignal(accountId: string, label: string) {
    const { rows } = await this.pool.query<{ count: number }>(
      `INSERT INTO personal_ai_signals (account_id, label, count) VALUES ($1, $2, 1)
       ON CONFLICT (account_id, label) DO UPDATE SET count = personal_ai_signals.count + 1, updated_at = NOW()
       RETURNING count`,
      [accountId, label],
    );
    return rows[0]?.count ?? 1;
  }
}
