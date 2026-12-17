import type { AccountPrincipal } from './auth.types.js';

export type ApiKeyRecord = {
  id: string;
  accountId: string;
  name: string;
  /** Safe-to-show identification, e.g. `alm_...Ab3f`. */
  hint: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  expiresAt: Date | null;
  revokedAt: Date | null;
};

export type ApiKeyLookup = ApiKeyRecord & { account: AccountPrincipal };

export type CreateApiKeyResult =
  | { status: 'created'; record: ApiKeyRecord }
  | { status: 'name_taken' }
  | { status: 'limit_reached' };

export const API_KEYS_STORE = Symbol('API_KEYS_STORE');

/** Persistence port of API keys (spec 025). */
export interface ApiKeysStore {
  /**
   * Creates a key unless the name is used by a non-revoked key of the account or
   * the account already has `maxActive` keys that are neither revoked nor expired.
   */
  create(input: {
    id: string;
    accountId: string;
    name: string;
    nameNormalized: string;
    keyHash: string;
    hint: string;
    expiresAt: Date | null;
    maxActive: number;
    now: Date;
  }): Promise<CreateApiKeyResult>;
  listByAccount(accountId: string): Promise<ApiKeyRecord[]>;
  findByHash(keyHash: string): Promise<ApiKeyLookup | null>;
  /** Idempotent. False when the key does not exist for that account. */
  revoke(accountId: string, id: string, at: Date): Promise<boolean>;
  touch(id: string, at: Date): Promise<void>;
}
