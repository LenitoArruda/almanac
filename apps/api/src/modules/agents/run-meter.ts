import { LimitReachedError, TOKEN_BUDGET_REASON } from './run-limits.config.js';

/** Token counts reported by a provider; any field may be missing. */
export type ProviderUsage = {
  inputTokens?: number | null;
  outputTokens?: number | null;
  totalTokens?: number | null;
};

export type RunTokens = {
  inputTokens: number;
  outputTokens: number;
  /** True when at least one call had no (complete) provider count and was estimated. */
  estimated: boolean;
};

/** Conservative estimate: assumes ~3 characters per token (real text is nearer 4). */
export function estimateTokens(chars: number): number {
  return Math.ceil(Math.max(0, chars) / 3);
}

const isCount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;

/**
 * Tokens consumed by one run (spec 017, CA3/CA4): every model call made on its
 * behalf records here, and `ensureAvailable()` stops new calls once the budget
 * is reached, so the overshoot is at most one generation.
 */
export class TokenMeter {
  private input = 0;
  private output = 0;
  private estimatedAny = false;

  constructor(private readonly budget: number) {}

  get total(): number {
    return this.input + this.output;
  }

  get tokens(): RunTokens {
    return {
      inputTokens: this.input,
      outputTokens: this.output,
      estimated: this.estimatedAny,
    };
  }

  /** Throws `LimitReachedError` (token budget reached) when no new call may start. */
  ensureAvailable(): void {
    if (this.total >= this.budget) {
      throw new LimitReachedError(TOKEN_BUDGET_REASON);
    }
  }

  /**
   * Records one call. Without complete provider numbers the call is estimated
   * from the characters sent and received, and marked as estimated.
   */
  record(
    usage: ProviderUsage | undefined,
    chars: { input: number; output: number },
  ): void {
    if (isCount(usage?.inputTokens) && isCount(usage?.outputTokens)) {
      this.input += usage.inputTokens;
      this.output += usage.outputTokens;
      return;
    }
    this.estimatedAny = true;
    if (isCount(usage?.totalTokens)) {
      const output = Math.min(usage.totalTokens, estimateTokens(chars.output));
      this.output += output;
      this.input += usage.totalTokens - output;
      return;
    }
    this.input += estimateTokens(chars.input);
    this.output += estimateTokens(chars.output);
  }
}

/** Lets a tool check the budget before a model call and record what it consumed. */
export type TokenMeterPort = Pick<TokenMeter, 'ensureAvailable' | 'record'>;
