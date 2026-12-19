import type {
  ApiKeyLookup,
  ApiKeyRecord,
  ApiKeysStore,
  CreateApiKeyResult,
} from './api-keys.types.js';
import type { AccountsStore } from './auth.types.js';

type Row = ApiKeyRecord & { nameNormalized: string; keyHash: string };

/** In-memory API keys store for unit tests and evals (no database). */
export class InMemoryApiKeysStore implements ApiKeysStore {
  readonly rows = new Map<string, Row>();

  constructor(private readonly accounts: AccountsStore) {}

  create(
    input: Parameters<ApiKeysStore['create']>[0],
  ): Promise<CreateApiKeyResult> {
    const own = [...this.rows.values()].filter(
      (row) => row.accountId === input.accountId && row.revokedAt === null,
    );
    const active = own.filter(
      (row) => row.expiresAt === null || row.expiresAt > input.now,
    );
    if (active.length >= input.maxActive) {
      return Promise.resolve({ status: 'limit_reached' });
    }
    if (own.some((row) => row.nameNormalized === input.nameNormalized)) {
      return Promise.resolve({ status: 'name_taken' });
    }
    const row: Row = {
      id: input.id,
      accountId: input.accountId,
      name: input.name,
      nameNormalized: input.nameNormalized,
      keyHash: input.keyHash,
      hint: input.hint,
      createdAt: input.now,
      lastUsedAt: null,
      expiresAt: input.expiresAt,
      revokedAt: null,
    };
    this.rows.set(row.id, row);
    return Promise.resolve({ status: 'created', record: toRecord(row) });
  }

  listByAccount(accountId: string): Promise<ApiKeyRecord[]> {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((row) => row.accountId === accountId)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map(toRecord),
    );
  }

  async findByHash(keyHash: string): Promise<ApiKeyLookup | null> {
    const row = [...this.rows.values()].find((r) => r.keyHash === keyHash);
    if (!row) return null;
    const account = await this.accounts.findById(row.accountId);
    return account ? { ...toRecord(row), account } : null;
  }

  revoke(accountId: string, id: string, at: Date): Promise<boolean> {
    const row = this.rows.get(id);
    if (!row || row.accountId !== accountId) return Promise.resolve(false);
    row.revokedAt ??= at;
    return Promise.resolve(true);
  }

  touch(id: string, at: Date): Promise<void> {
    const row = this.rows.get(id);
    if (row) row.lastUsedAt = at;
    return Promise.resolve();
  }
}

function toRecord(row: Row): ApiKeyRecord {
  return {
    id: row.id,
    accountId: row.accountId,
    name: row.name,
    hint: row.hint,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    expiresAt: row.expiresAt,
    revokedAt: row.revokedAt,
  };
}
