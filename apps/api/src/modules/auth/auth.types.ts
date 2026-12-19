/** The authenticated account attached to a request (spec 016). */
export type AccountPrincipal = {
  id: string;
  email: string;
  /** Vector database namespace of the account's /rag documents ('' = legacy default). */
  ragNamespace: string;
  /** How the request authenticated (spec 025); set by the guard, absent elsewhere. */
  authMethod?: 'session' | 'api_key';
  apiKeyId?: string;
};

export type AccountRecord = AccountPrincipal & { createdAt: Date };

export type AccountWithPassword = AccountRecord & { passwordHash: string };

export type SessionRecord = { account: AccountPrincipal; expiresAt: Date };

export const ACCOUNTS_STORE = Symbol('ACCOUNTS_STORE');

/** Persistence port of accounts and sessions. */
export interface AccountsStore {
  /**
   * Creates an account. The first account ever created adopts the data that
   * existed before accounts did (spec 016, CA11). Returns null when the email
   * is already registered.
   */
  createAccount(input: {
    id: string;
    email: string;
    passwordHash: string;
  }): Promise<AccountRecord | null>;
  findByEmail(email: string): Promise<AccountWithPassword | null>;
  findById(id: string): Promise<AccountPrincipal | null>;
  createSession(input: {
    tokenHash: string;
    accountId: string;
    expiresAt: Date;
  }): Promise<void>;
  /** Only sessions that have not expired. */
  findSession(tokenHash: string): Promise<SessionRecord | null>;
  deleteSession(tokenHash: string): Promise<void>;
  deleteExpiredSessions(): Promise<number>;
}
