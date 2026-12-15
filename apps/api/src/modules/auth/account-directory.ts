import { Inject, Injectable } from '@nestjs/common';
import { ACCOUNTS_STORE, type AccountsStore } from './auth.types.js';

/** Looks up account data for runs that have no request (cron, webhook, chain). */
@Injectable()
export class AccountDirectory {
  // A namespace never changes once the account exists, so it is safe to remember.
  private readonly namespaces = new Map<string, string>();

  constructor(@Inject(ACCOUNTS_STORE) private readonly store: AccountsStore) {}

  /** Vector namespace of the account's documents; '' (legacy) for no owner. */
  async ragNamespaceOf(accountId: string | null): Promise<string> {
    if (!accountId) return '';
    const known = this.namespaces.get(accountId);
    if (known !== undefined) return known;
    const account = await this.store.findById(accountId);
    const namespace = account?.ragNamespace ?? accountId;
    if (account) this.namespaces.set(accountId, namespace);
    return namespace;
  }
}
