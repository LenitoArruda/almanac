/**
 * Cost and time limits of a run (spec 017). Every value comes from the
 * environment, but none can be switched off: a missing, invalid, zero or
 * negative value falls back to the safe default (CA8).
 */
export type RunLimits = {
  /** Largest single input field (prompt, webhook payload, history turn), in characters. */
  maxInputChars: number;
  /** Largest input plus conversation history, in characters. */
  maxTotalInputChars: number;
  /** Output tokens allowed in one model generation. */
  maxOutputTokens: number;
  /** Input plus output tokens a run may consume before no new model call starts. */
  tokenBudget: number;
  /** Hard time limit of a run, in milliseconds (`AGENT_LOOP_MAX_DURATION_MS`). */
  maxDurationMs: number;
  /** Runs of one account in progress at the same time. */
  maxConcurrentRuns: number;
  /** Runs one account may start per minute. */
  maxRunsPerMinute: number;
  /** Calls per minute to the webhook of one agent. */
  maxWebhookCallsPerMinute: number;
};

export const DEFAULT_RUN_LIMITS: Readonly<RunLimits> = {
  maxInputChars: 20_000,
  maxTotalInputChars: 60_000,
  maxOutputTokens: 2_048,
  tokenBudget: 50_000,
  maxDurationMs: 120_000,
  maxConcurrentRuns: 5,
  maxRunsPerMinute: 30,
  maxWebhookCallsPerMinute: 10,
};

/**
 * Extra time, after the time limit, that cleanup (killing a child process,
 * writing the history) may take before the run is considered late. The run is
 * interrupted at the limit itself; this is the tolerance of the guarantee.
 */
export const TIME_LIMIT_TOLERANCE_MS = 5_000;

/** Reason stored when a run stops by time or by budget (also `LimitReachedError.reason`). */
export const TIME_LIMIT_REASON = 'time limit reached';
export const TOKEN_BUDGET_REASON = 'token budget reached';

export function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

export function readRunLimits(env: NodeJS.ProcessEnv = process.env): RunLimits {
  const d = DEFAULT_RUN_LIMITS;
  return {
    maxInputChars: positiveInt(env.RUN_MAX_INPUT_CHARS, d.maxInputChars),
    maxTotalInputChars: positiveInt(
      env.RUN_MAX_TOTAL_INPUT_CHARS,
      d.maxTotalInputChars,
    ),
    maxOutputTokens: positiveInt(env.RUN_MAX_OUTPUT_TOKENS, d.maxOutputTokens),
    tokenBudget: positiveInt(env.RUN_TOKEN_BUDGET, d.tokenBudget),
    maxDurationMs: positiveInt(env.AGENT_LOOP_MAX_DURATION_MS, d.maxDurationMs),
    maxConcurrentRuns: positiveInt(env.RUN_MAX_CONCURRENT, d.maxConcurrentRuns),
    maxRunsPerMinute: positiveInt(env.RUN_MAX_PER_MINUTE, d.maxRunsPerMinute),
    maxWebhookCallsPerMinute: positiveInt(
      env.WEBHOOK_MAX_PER_MINUTE,
      d.maxWebhookCallsPerMinute,
    ),
  };
}

/** Raised when a limit stops a run: the loop turns it into `exhausted`, never `failed`. */
export class LimitReachedError extends Error {
  constructor(
    readonly reason: typeof TIME_LIMIT_REASON | typeof TOKEN_BUDGET_REASON,
  ) {
    super(reason);
    this.name = 'LimitReachedError';
  }
}

export type RunInputIssue = { path: string; message: string };

/**
 * Size limits of a manual run's input (spec 017, CA1): each field, and the
 * input together with the conversation history. Lengths are in characters.
 */
export function validateRunInputSize(
  data: { input: string; history?: { content: string }[] },
  limits: Pick<RunLimits, 'maxInputChars' | 'maxTotalInputChars'>,
): RunInputIssue[] {
  const issues: RunInputIssue[] = [];
  const tooLong = (path: string, message: string) =>
    issues.push({ path, message });
  if (data.input.length > limits.maxInputChars) {
    tooLong(
      'input',
      `input is too long (maximum ${limits.maxInputChars} characters)`,
    );
  }
  let total = data.input.length;
  (data.history ?? []).forEach((turn, index) => {
    total += turn.content.length;
    if (turn.content.length > limits.maxInputChars) {
      tooLong(
        `history.${index}.content`,
        `history message is too long (maximum ${limits.maxInputChars} characters)`,
      );
    }
  });
  if (total > limits.maxTotalInputChars) {
    tooLong(
      'history',
      `input and history together are too long (maximum ${limits.maxTotalInputChars} characters)`,
    );
  }
  return issues;
}
