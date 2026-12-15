/**
 * Configuration of the optional live mode (spec 019, CA6). The live mode calls
 * a real model and costs real tokens, so it is off unless asked for, and it
 * always has a ceiling on the tokens it may spend.
 *
 * - `EVALS_LIVE=true` turns it on (anything else, or nothing, is off).
 * - `EVALS_LIVE_TOKEN_CEILING` caps the tokens of the whole execution (default
 *   100000). A missing, invalid, zero or negative value falls back to the
 *   default: the ceiling cannot be switched off.
 * - `EVALS_LIVE_MODEL` is the model the agents use (default `openai/gpt-4o-mini`).
 */
export const DEFAULT_TOKEN_CEILING = 100_000;
export const DEFAULT_LIVE_MODEL = 'openai/gpt-4o-mini';

export type LiveConfig = {
  enabled: boolean;
  tokenCeiling: number;
  model: string;
};

export function readLiveConfig(
  env: NodeJS.ProcessEnv = process.env,
): LiveConfig {
  const ceiling = Number(env.EVALS_LIVE_TOKEN_CEILING);
  return {
    enabled: env.EVALS_LIVE === 'true',
    tokenCeiling:
      Number.isSafeInteger(ceiling) && ceiling > 0
        ? ceiling
        : DEFAULT_TOKEN_CEILING,
    model: env.EVALS_LIVE_MODEL?.trim() || DEFAULT_LIVE_MODEL,
  };
}

/** What stops the live mode from starting, as one message per problem; empty when it may start. */
export function startProblems(
  config: LiveConfig,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const problems: string[] = [];
  if (!config.enabled) {
    problems.push(
      'The live evals are off. They call a real model and cost real tokens: set EVALS_LIVE=true (in the environment or in .env) to run them on purpose.',
    );
  }
  if (config.model.startsWith('openai/') && !env.OPENAI_API_KEY?.trim()) {
    problems.push(
      `The model ${config.model} needs OPENAI_API_KEY, which is not set.`,
    );
  }
  return problems;
}

/** The notice printed before anything is spent. */
export function costWarning(config: LiveConfig): string {
  return [
    '',
    'LIVE EVALS - THIS RUN SPENDS REAL TOKENS',
    `  model:          ${config.model}`,
    `  token ceiling:  ${config.tokenCeiling.toLocaleString('en-US')} tokens for the whole execution (EVALS_LIVE_TOKEN_CEILING)`,
    '  The run stops starting new cases once the ceiling is reached and then',
    '  exits with a non-zero code, because an interrupted run is incomplete.',
    '  Your provider bills what is actually used; the platform counts input and',
    '  output tokens as the provider reports them.',
    '',
  ].join('\n');
}
