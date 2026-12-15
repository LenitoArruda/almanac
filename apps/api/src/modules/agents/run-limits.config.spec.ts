import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RUN_LIMITS,
  readRunLimits,
  type RunLimits,
} from './run-limits.config.js';

const VARIABLES: [string, keyof RunLimits][] = [
  ['RUN_MAX_INPUT_CHARS', 'maxInputChars'],
  ['RUN_MAX_TOTAL_INPUT_CHARS', 'maxTotalInputChars'],
  ['RUN_MAX_OUTPUT_TOKENS', 'maxOutputTokens'],
  ['RUN_TOKEN_BUDGET', 'tokenBudget'],
  ['AGENT_LOOP_MAX_DURATION_MS', 'maxDurationMs'],
  ['RUN_MAX_CONCURRENT', 'maxConcurrentRuns'],
  ['RUN_MAX_PER_MINUTE', 'maxRunsPerMinute'],
  ['WEBHOOK_MAX_PER_MINUTE', 'maxWebhookCallsPerMinute'],
];

describe('readRunLimits (CA8)', () => {
  it('uses the safe defaults when nothing is configured', () => {
    expect(readRunLimits({})).toEqual(DEFAULT_RUN_LIMITS);
    expect(DEFAULT_RUN_LIMITS).toMatchObject({
      maxInputChars: 20_000,
      maxTotalInputChars: 60_000,
      maxOutputTokens: 2_048,
      tokenBudget: 50_000,
      maxDurationMs: 120_000,
      maxConcurrentRuns: 5,
      maxRunsPerMinute: 30,
      maxWebhookCallsPerMinute: 10,
    });
  });

  it.each(VARIABLES)('%s accepts a positive integer', (name, key) => {
    expect(readRunLimits({ [name]: '7' })[key]).toBe(7);
  });

  it.each(VARIABLES)(
    '%s falls back to the default when empty, invalid, zero or negative',
    (name, key) => {
      for (const bad of [
        '',
        '  ',
        'abc',
        '0',
        '-1',
        '-100',
        '1.5',
        'NaN',
        'Infinity',
        '1e400',
      ]) {
        expect(readRunLimits({ [name]: bad })[key]).toBe(
          DEFAULT_RUN_LIMITS[key],
        );
      }
    },
  );
});
