/**
 * The token ceiling of one live execution (spec 019, CA6). Every case reports
 * the tokens it spent; before each case the ceiling says how much the case may
 * still spend, and says "stop" when there is not enough left to be worth a call.
 */

/** Below this many tokens left, no new case starts (a run needs room for a reply and its checks). */
export const MIN_TOKENS_TO_START = 2_000;

/** The most one case may spend, so a single runaway case cannot take the whole ceiling. */
export const MAX_TOKENS_PER_CASE = 20_000;

export class TokenCeiling {
  private used = 0;

  constructor(readonly limit: number) {
    if (!Number.isSafeInteger(limit) || limit <= 0) {
      throw new Error('The token ceiling must be a positive integer');
    }
  }

  get spent(): number {
    return this.used;
  }

  get remaining(): number {
    return Math.max(0, this.limit - this.used);
  }

  /** True once the ceiling no longer allows a new case to start. */
  get exhausted(): boolean {
    return this.remaining < MIN_TOKENS_TO_START;
  }

  /** Adds the tokens a case spent (ignores anything that is not a positive number). */
  record(tokens: number): void {
    if (Number.isFinite(tokens) && tokens > 0) this.used += tokens;
  }

  /**
   * The token budget to give the next case: what is left, capped per case. It
   * is never zero or negative (the platform would read that as "use the
   * default" and spend more than the ceiling allows), so when there is not
   * enough left the answer is `null` and the case does not start.
   */
  nextCaseBudget(): number | null {
    if (this.exhausted) return null;
    return Math.min(this.remaining, MAX_TOKENS_PER_CASE);
  }
}
