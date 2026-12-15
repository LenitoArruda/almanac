import { HttpException, Inject, Injectable, Optional } from '@nestjs/common';
import { RateLimiter, type Clock } from '../auth/throttle.js';
import { readRunLimits, type RunLimits } from './run-limits.config.js';

export type RunLimitName =
  'concurrent_runs' | 'runs_per_minute' | 'webhook_calls_per_minute';

/** A run (or webhook call) was refused by a frequency or simultaneity limit (spec 017, CA5). */
export class RunLimitError extends Error {
  constructor(readonly limit: RunLimitName) {
    super(`Run limit reached: ${limit}`);
    this.name = 'RunLimitError';
  }
}

/** Slot of one run in progress; `release()` is idempotent. */
export type RunLease = { release(): void };

export type RunAdmissionOptions = { env?: NodeJS.ProcessEnv; now?: Clock };
export const RUN_ADMISSION_OPTIONS = Symbol('RUN_ADMISSION_OPTIONS');

const MINUTE = 60_000;

/**
 * Decides whether an account may start a run now (spec 017, CA5): runs in
 * progress and runs started per minute per account, plus calls per minute to
 * one agent's webhook. In memory, per process; the clock is injectable so
 * tests and evals never wait.
 */
@Injectable()
export class RunAdmission {
  private readonly env: NodeJS.ProcessEnv;
  private readonly running = new Map<string, number>();
  private readonly starts: RateLimiter;
  private readonly webhookCalls: RateLimiter;

  constructor(
    @Optional()
    @Inject(RUN_ADMISSION_OPTIONS)
    options?: RunAdmissionOptions,
  ) {
    this.env = options?.env ?? process.env;
    const now = options?.now ?? Date.now;
    const limits = readRunLimits(this.env);
    this.starts = new RateLimiter(limits.maxRunsPerMinute, MINUTE, now);
    this.webhookCalls = new RateLimiter(
      limits.maxWebhookCallsPerMinute,
      MINUTE,
      now,
    );
  }

  get limits(): RunLimits {
    return readRunLimits(this.env);
  }

  /**
   * Reserves a simultaneous-run slot for the account and counts one start in
   * the current minute. Pass `countStart: false` for an approved plan: it only
   * resumes a run that was already counted when it started planning.
   * Throws `RunLimitError` when a limit is exceeded; nothing is held then.
   */
  acquire(
    accountKey: string,
    options: { countStart?: boolean } = {},
  ): RunLease {
    const current = this.running.get(accountKey) ?? 0;
    if (current >= this.limits.maxConcurrentRuns) {
      throw new RunLimitError('concurrent_runs');
    }
    if (options.countStart !== false && !this.starts.tryConsume(accountKey)) {
      throw new RunLimitError('runs_per_minute');
    }
    this.running.set(accountKey, current + 1);
    let released = false;
    return {
      release: () => {
        if (released) return;
        released = true;
        const left = (this.running.get(accountKey) ?? 1) - 1;
        if (left <= 0) this.running.delete(accountKey);
        else this.running.set(accountKey, left);
      },
    };
  }

  /** Counts one call to an agent's webhook; throws when it exceeds the per-minute limit. */
  checkWebhook(agentId: string): void {
    if (!this.webhookCalls.tryConsume(agentId)) {
      throw new RunLimitError('webhook_calls_per_minute');
    }
  }
}

/** The account whose limits apply to an agent's runs; agents from before accounts share one. */
export function accountKeyOf(agent: { ownerId: string | null }): string {
  return agent.ownerId ?? 'legacy';
}

/** The `429` every run, webhook or approval refused by a limit answers with (generic, no internals). */
export function tooManyRuns(): HttpException {
  return new HttpException(
    { statusCode: 429, message: 'Too many runs. Try again in a moment.' },
    429,
  );
}
