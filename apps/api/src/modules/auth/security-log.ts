import { Injectable, Logger } from '@nestjs/common';

export type SecurityEventType =
  | 'login_failed'
  | 'login_locked'
  | 'signup_rate_limited'
  | 'access_denied'
  | 'origin_rejected'
  | 'cross_account_access'
  | 'run_limit_exceeded'
  | 'guardrail_blocked';

/**
 * Fields are deliberately a closed set: never a password, token, webhook token,
 * email or content of an agent (spec 016, CA13).
 */
export type SecurityEventFields = {
  accountId?: string;
  /** Guardrail blocks (spec 018): the agent and run, never their content. */
  agentId?: string;
  runId?: string;
  stage?: string;
  category?: string;
  method?: string;
  /** The route pattern (e.g. `/agents/:id`), never the real URL. */
  route?: string;
  reason?: string;
};

/** Security events as structured log lines. */
@Injectable()
export class SecurityLog {
  private readonly logger = new Logger('Security');

  event(type: SecurityEventType, fields: SecurityEventFields = {}): void {
    this.logger.warn(
      JSON.stringify({ event: type, at: new Date().toISOString(), ...fields }),
    );
  }
}
