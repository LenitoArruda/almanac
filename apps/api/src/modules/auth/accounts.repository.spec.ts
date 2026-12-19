import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { AccountsRepository } from './accounts.repository.js';

type Call = { sql: string; params?: unknown[] };

/** A pool whose transaction client replays canned answers and records every statement. */
function fakePool(options: { existingEmail?: boolean; accounts?: number }) {
  const calls: Call[] = [];
  const row = {
    id: 'new-id',
    email: 'a@b.co',
    rag_namespace: '',
    created_at: new Date('2026-01-01T00:00:00Z'),
  };
  const client = {
    query: (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT 1 FROM accounts')) {
        return Promise.resolve({
          rowCount: options.existingEmail ? 1 : 0,
          rows: [],
        });
      }
      if (sql.startsWith('SELECT count')) {
        return Promise.resolve({ rows: [{ n: options.accounts ?? 0 }] });
      }
      if (sql.includes('INSERT INTO accounts')) {
        return Promise.resolve({
          rows: [{ ...row, rag_namespace: String(params?.[3]) }],
        });
      }
      return Promise.resolve({ rowCount: 0, rows: [] });
    },
    release: () => undefined,
  };
  const pool = { connect: () => Promise.resolve(client) } as unknown as Pool;
  return { pool, calls };
}

const input = { id: 'new-id', email: 'a@b.co', passwordHash: 'hash' };

describe('AccountsRepository.createAccount (spec 016, CA11)', () => {
  it('the first account adopts the legacy agents and keeps the default vector namespace', async () => {
    const { pool, calls } = fakePool({ accounts: 0 });
    const account = await new AccountsRepository(pool).createAccount(input);

    expect(account?.ragNamespace).toBe('');
    const adoption = calls.find((c) => c.sql.startsWith('UPDATE agents'));
    expect(adoption?.sql).toContain('owner_id IS NULL');
    expect(adoption?.params).toEqual(['new-id']);
    expect(calls.map((c) => c.sql)).toContain('COMMIT');
    // Sign-ups are serialized, so exactly one account is "the first".
    expect(calls.some((c) => c.sql.includes('LOCK TABLE accounts'))).toBe(true);
  });

  it('later accounts own nothing from before and get their own namespace', async () => {
    const { pool, calls } = fakePool({ accounts: 1 });
    const account = await new AccountsRepository(pool).createAccount(input);

    expect(account?.ragNamespace).toBe('new-id');
    expect(calls.some((c) => c.sql.startsWith('UPDATE agents'))).toBe(false);
  });

  it('returns null and rolls back when the email is already registered', async () => {
    const { pool, calls } = fakePool({ existingEmail: true, accounts: 1 });
    await expect(
      new AccountsRepository(pool).createAccount(input),
    ).resolves.toBeNull();
    expect(calls.map((c) => c.sql)).toContain('ROLLBACK');
    expect(calls.some((c) => c.sql.includes('INSERT INTO accounts'))).toBe(
      false,
    );
  });
});
