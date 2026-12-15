import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.constants.js';
import type {
  AccountPrincipal,
  AccountRecord,
  AccountsStore,
  AccountWithPassword,
  SessionRecord,
} from './auth.types.js';

type AccountRow = {
  id: string;
  email: string;
  rag_namespace: string;
  created_at: Date;
};

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505'
  );
}

@Injectable()
export class AccountsRepository implements AccountsStore {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async createAccount(input: {
    id: string;
    email: string;
    passwordHash: string;
  }): Promise<AccountRecord | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Serializes sign-ups so that exactly one account is "the first" and adopts the legacy data.
      await client.query('LOCK TABLE accounts IN EXCLUSIVE MODE');
      const existing = await client.query(
        'SELECT 1 FROM accounts WHERE email = $1',
        [input.email],
      );
      if ((existing.rowCount ?? 0) > 0) {
        await client.query('ROLLBACK');
        return null;
      }
      const count = await client.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM accounts',
      );
      const first = (count.rows[0]?.n ?? 0) === 0;
      // The first account keeps the default vector namespace, where the legacy documents live.
      const ragNamespace = first ? '' : input.id;
      const inserted = await client.query<AccountRow>(
        `INSERT INTO accounts (id, email, password_hash, rag_namespace)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, rag_namespace, created_at`,
        [input.id, input.email, input.passwordHash, ragNamespace],
      );
      if (first) {
        await client.query(
          'UPDATE agents SET owner_id = $1 WHERE owner_id IS NULL',
          [input.id],
        );
      }
      await client.query('COMMIT');
      const row = inserted.rows[0] as AccountRow;
      return {
        id: row.id,
        email: row.email,
        ragNamespace: row.rag_namespace,
        createdAt: row.created_at,
      };
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      if (isUniqueViolation(error)) return null;
      throw error;
    } finally {
      client.release();
    }
  }

  async findByEmail(email: string): Promise<AccountWithPassword | null> {
    const result = await this.pool.query<
      AccountRow & { password_hash: string }
    >(
      `SELECT id, email, password_hash, rag_namespace, created_at
       FROM accounts WHERE email = $1`,
      [email],
    );
    const row = result.rows[0];
    return row
      ? {
          id: row.id,
          email: row.email,
          ragNamespace: row.rag_namespace,
          createdAt: row.created_at,
          passwordHash: row.password_hash,
        }
      : null;
  }

  async findById(id: string): Promise<AccountPrincipal | null> {
    const result = await this.pool.query<AccountRow>(
      'SELECT id, email, rag_namespace, created_at FROM accounts WHERE id = $1',
      [id],
    );
    const row = result.rows[0];
    return row
      ? { id: row.id, email: row.email, ragNamespace: row.rag_namespace }
      : null;
  }

  async createSession(input: {
    tokenHash: string;
    accountId: string;
    expiresAt: Date;
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO sessions (token_hash, account_id, expires_at) VALUES ($1, $2, $3)`,
      [input.tokenHash, input.accountId, input.expiresAt],
    );
  }

  async findSession(tokenHash: string): Promise<SessionRecord | null> {
    const result = await this.pool.query<AccountRow & { expires_at: Date }>(
      `SELECT a.id, a.email, a.rag_namespace, a.created_at, s.expires_at
       FROM sessions s JOIN accounts a ON a.id = s.account_id
       WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
      [tokenHash],
    );
    const row = result.rows[0];
    return row
      ? {
          account: {
            id: row.id,
            email: row.email,
            ragNamespace: row.rag_namespace,
          },
          expiresAt: row.expires_at,
        }
      : null;
  }

  async deleteSession(tokenHash: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [
      tokenHash,
    ]);
  }

  async deleteExpiredSessions(): Promise<number> {
    const result = await this.pool.query(
      'DELETE FROM sessions WHERE expires_at <= NOW()',
    );
    return result.rowCount ?? 0;
  }
}
