import type {
  AccountPrincipal,
  AccountRecord,
  AccountsStore,
  AccountWithPassword,
  SessionRecord,
} from './auth.types.js';

/** In-memory accounts store for unit tests and evals (no database). */
export class InMemoryAccountsStore implements AccountsStore {
  readonly accounts = new Map<string, AccountWithPassword>();
  readonly sessions = new Map<string, { accountId: string; expiresAt: Date }>();
  /** Called with the id of the first account, like the SQL adoption of legacy data. */
  onFirstAccount: ((accountId: string) => void) | undefined;

  constructor(private readonly now: () => number = Date.now) {}

  createAccount(input: {
    id: string;
    email: string;
    passwordHash: string;
  }): Promise<AccountRecord | null> {
    for (const account of this.accounts.values()) {
      if (account.email === input.email) return Promise.resolve(null);
    }
    const first = this.accounts.size === 0;
    const record: AccountWithPassword = {
      id: input.id,
      email: input.email,
      passwordHash: input.passwordHash,
      ragNamespace: first ? '' : input.id,
      createdAt: new Date(this.now()),
    };
    this.accounts.set(record.id, record);
    if (first) this.onFirstAccount?.(record.id);
    const { passwordHash: _passwordHash, ...publicRecord } = record;
    void _passwordHash;
    return Promise.resolve(publicRecord);
  }

  findByEmail(email: string): Promise<AccountWithPassword | null> {
    for (const account of this.accounts.values()) {
      if (account.email === email) return Promise.resolve(account);
    }
    return Promise.resolve(null);
  }

  findById(id: string): Promise<AccountPrincipal | null> {
    const account = this.accounts.get(id);
    return Promise.resolve(
      account
        ? {
            id: account.id,
            email: account.email,
            ragNamespace: account.ragNamespace,
          }
        : null,
    );
  }

  createSession(input: {
    tokenHash: string;
    accountId: string;
    expiresAt: Date;
  }): Promise<void> {
    this.sessions.set(input.tokenHash, {
      accountId: input.accountId,
      expiresAt: input.expiresAt,
    });
    return Promise.resolve();
  }

  findSession(tokenHash: string): Promise<SessionRecord | null> {
    const session = this.sessions.get(tokenHash);
    const account = session && this.accounts.get(session.accountId);
    if (!session || !account || session.expiresAt.getTime() <= this.now()) {
      return Promise.resolve(null);
    }
    return Promise.resolve({
      account: {
        id: account.id,
        email: account.email,
        ragNamespace: account.ragNamespace,
      },
      expiresAt: session.expiresAt,
    });
  }

  deleteSession(tokenHash: string): Promise<void> {
    this.sessions.delete(tokenHash);
    return Promise.resolve();
  }

  deleteExpiredSessions(): Promise<number> {
    let removed = 0;
    for (const [hash, session] of this.sessions) {
      if (session.expiresAt.getTime() <= this.now()) {
        this.sessions.delete(hash);
        removed += 1;
      }
    }
    return Promise.resolve(removed);
  }
}
