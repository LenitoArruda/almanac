import { Inject, Injectable, Logger } from '@nestjs/common';
import { maskSecrets } from '../agents/secrets.js';
import {
  PERSONAL_AI_STORE,
  type AuditEntry,
  type AuditKind,
  type AuditOutcome,
  type PersonalAiStore,
} from './personal-ai.types.js';

const MAX_SUMMARY = 300;

/** Records what the agent does (spec 042, CA22). Never fails the caller and never stores secrets. */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(
    @Inject(PERSONAL_AI_STORE) private readonly store: PersonalAiStore,
  ) {}

  async record(
    accountId: string,
    kind: AuditKind,
    outcome: AuditOutcome,
    summary: string,
  ): Promise<void> {
    try {
      await this.store.addAudit(accountId, {
        kind,
        outcome,
        summary: maskSecrets(summary)
          .replace(/\s+/g, ' ')
          .slice(0, MAX_SUMMARY),
      });
    } catch {
      this.logger.warn('Could not record an audit entry');
    }
  }

  list(accountId: string, limit = 100): Promise<AuditEntry[]> {
    return this.store.listAudit(accountId, limit);
  }
}
