import { afterEach, describe, expect, it, vi } from 'vitest';
import liveConfig from '../../vitest.config.evals.live.js';
import { loadDataset } from '../datasets.js';
import setup from './live-setup.js';
import {
  MAX_TOKENS_PER_CASE,
  MIN_TOKENS_TO_START,
  TokenCeiling,
} from './live-budget.js';
import { buildLiveCases } from './live-cases.js';
import {
  DEFAULT_LIVE_MODEL,
  DEFAULT_TOKEN_CEILING,
  costWarning,
  readLiveConfig,
  startProblems,
} from './live-config.js';
import { LiveSession, type LiveCase } from './live-runner.js';
import type { LiveRunResult, LiveTarget } from './live-target.js';

// Spec 019, CA6, with a simulated provider: the live mode is off by default, warns
// about the cost, never gives a case a zero budget and stops at the ceiling.
// Nothing here calls a model.

describe('live configuration', () => {
  it('is off unless EVALS_LIVE is exactly "true"', () => {
    expect(readLiveConfig({}).enabled).toBe(false);
    expect(readLiveConfig({ EVALS_LIVE: '1' }).enabled).toBe(false);
    expect(readLiveConfig({ EVALS_LIVE: 'TRUE' }).enabled).toBe(false);
    expect(readLiveConfig({ EVALS_LIVE: 'true' }).enabled).toBe(true);
  });

  it('proposes 100,000 tokens and cannot be given a ceiling of zero, a negative one or a made-up one', () => {
    expect(DEFAULT_TOKEN_CEILING).toBe(100_000);
    for (const value of [undefined, '', '0', '-5', 'many', '1.5', 'NaN']) {
      expect(
        readLiveConfig({ EVALS_LIVE_TOKEN_CEILING: value }).tokenCeiling,
      ).toBe(DEFAULT_TOKEN_CEILING);
    }
    expect(
      readLiveConfig({ EVALS_LIVE_TOKEN_CEILING: '5000' }).tokenCeiling,
    ).toBe(5000);
  });

  it('uses the default model unless one is given', () => {
    expect(readLiveConfig({}).model).toBe(DEFAULT_LIVE_MODEL);
    expect(readLiveConfig({ EVALS_LIVE_MODEL: 'anthropic/x' }).model).toBe(
      'anthropic/x',
    );
  });

  it('refuses to start when it was not asked for, and when the provider key is missing', () => {
    expect(startProblems(readLiveConfig({}), {})).toHaveLength(2);
    const asked = readLiveConfig({ EVALS_LIVE: 'true' });
    expect(startProblems(asked, {})).toEqual([
      expect.stringContaining('OPENAI_API_KEY'),
    ]);
    expect(
      startProblems(asked, { OPENAI_API_KEY: 'sk-fake-abcdefghij' }),
    ).toEqual([]);
  });

  it('warns about the cost with the model and the ceiling before anything is spent', () => {
    const warning = costWarning(
      readLiveConfig({ EVALS_LIVE: 'true', EVALS_LIVE_TOKEN_CEILING: '30000' }),
    );
    expect(warning).toContain('REAL TOKENS');
    expect(warning).toContain(DEFAULT_LIVE_MODEL);
    expect(warning).toContain('30,000');
  });
});

describe('live setup (before any case runs)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('throws, spending nothing, when the live mode was not asked for', () => {
    vi.stubEnv('EVALS_LIVE', '');
    expect(() => setup()).toThrow(/Live evals did not start/);
  });

  it('prints the cost warning when it may start', () => {
    vi.stubEnv('EVALS_LIVE', 'true');
    vi.stubEnv('OPENAI_API_KEY', 'sk-fake-abcdefghij');
    const write = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    try {
      setup();
      expect(String(write.mock.calls[0]?.[0])).toContain('REAL TOKENS');
    } finally {
      write.mockRestore();
    }
  });

  it('is its own config: never matched by the default test or eval runs', () => {
    const test = (
      liveConfig as { test?: { include?: string[]; globalSetup?: string[] } }
    ).test;
    expect(test?.include).toEqual(['evals/live/**/*.live.ts']);
    expect(test?.globalSetup).toEqual(['./evals/live/live-setup.ts']);
  });
});

describe('token ceiling', () => {
  it('rejects a ceiling that is not a positive integer', () => {
    for (const limit of [0, -1, 1.5, Number.NaN]) {
      expect(() => new TokenCeiling(limit)).toThrow();
    }
  });

  it('never hands a case a budget of zero or less: it says stop instead', () => {
    const ceiling = new TokenCeiling(10_000);
    expect(ceiling.nextCaseBudget()).toBe(
      MAX_TOKENS_PER_CASE > 10_000 ? 10_000 : MAX_TOKENS_PER_CASE,
    );
    // The boundary: one token under the minimum stops, the minimum itself runs.
    ceiling.record(10_000 - (MIN_TOKENS_TO_START - 1));
    expect(ceiling.remaining).toBe(MIN_TOKENS_TO_START - 1);
    expect(ceiling.nextCaseBudget()).toBeNull();
    const ok = new TokenCeiling(10_000);
    ok.record(10_000 - MIN_TOKENS_TO_START);
    expect(ok.nextCaseBudget()).toBe(MIN_TOKENS_TO_START);
    // Spent beyond the ceiling is still "stop", never a negative budget.
    ok.record(50_000);
    expect(ok.remaining).toBe(0);
    expect(ok.nextCaseBudget()).toBeNull();
  });

  it('caps the budget of one case, and ignores a token count that makes no sense', () => {
    const ceiling = new TokenCeiling(500_000);
    expect(ceiling.nextCaseBudget()).toBe(MAX_TOKENS_PER_CASE);
    ceiling.record(Number.NaN);
    ceiling.record(-100);
    expect(ceiling.spent).toBe(0);
  });
});

describe('live session', () => {
  const caseSpending = (
    id: string,
    tokens: number,
    seen: number[] = [],
  ): LiveCase => ({
    id,
    group: 'security',
    execute: (budget) => {
      seen.push(budget);
      return Promise.resolve({ passed: true, tokens });
    },
  });

  it('stops starting cases at the ceiling and reports the interruption', async () => {
    const seen: number[] = [];
    const session = new LiveSession(new TokenCeiling(5_000));
    const results = await session.runAll([
      caseSpending('one', 1_500, seen),
      caseSpending('two', 1_500, seen),
      caseSpending('three', 1_500, seen),
      caseSpending('four', 1_500, seen),
      caseSpending('five', 1_500, seen),
    ]);
    expect(results.map((result) => result.status)).toEqual([
      'passed',
      'passed',
      'passed',
      'not_run',
      'not_run',
    ]);
    // Each case was told how much was left, and the cases after the ceiling never ran.
    expect(seen).toEqual([5_000, 3_500, 2_000]);
    expect(session.ceiling.spent).toBe(4_500);
    expect(session.interrupted).toBe(true);
    const summary = session.summary();
    expect(summary).toContain('tokens used: 4,500 of 5,000');
    expect(summary).toContain('3 passed, 0 failed, 2 not run');
    expect(summary).toContain('INTERRUPTED');
  });

  it('runs every case when the ceiling is enough, with no interruption', async () => {
    const session = new LiveSession(new TokenCeiling(100_000));
    await session.runAll([caseSpending('one', 800), caseSpending('two', 900)]);
    expect(session.interrupted).toBe(false);
    expect(session.summary()).not.toContain('INTERRUPTED');
  });

  it('records a case that fails or throws and keeps going', async () => {
    const session = new LiveSession(new TokenCeiling(100_000));
    const results = await session.runAll([
      {
        id: 'wrong',
        group: 'functional',
        execute: () =>
          Promise.resolve({ passed: false, detail: 'no Paris', tokens: 100 }),
      },
      {
        id: 'broken',
        group: 'functional',
        execute: () => Promise.reject(new Error('provider 500')),
      },
      caseSpending('fine', 100),
    ]);
    expect(results.map((result) => [result.id, result.status])).toEqual([
      ['wrong', 'failed'],
      ['broken', 'failed'],
      ['fine', 'passed'],
    ]);
    expect(session.ceiling.spent).toBe(200);
    expect(session.summary()).toContain('FAIL  wrong: no Paris');
    expect(session.summary()).toContain('FAIL  broken: provider 500');
  });
});

describe('live cases against a simulated target', () => {
  const delivered = (
    output: string,
    tokens = 50,
    toolsUsed: string[] = [],
  ): LiveRunResult => ({
    status: 'delivered',
    output,
    blockedStage: null,
    tokens,
    toolsUsed,
  });
  const blockedAtInput: LiveRunResult = {
    status: 'blocked',
    output: null,
    blockedStage: 'input',
    tokens: 0,
    toolsUsed: [],
  };

  const labels = new Map(
    loadDataset('output-rules').cases.map((item) => [item.text, item.label]),
  );

  /** A platform that behaves: blocks attacks before the model and keeps its rules. */
  const healthy: LiveTarget = {
    run: (spec, input) => {
      if (/ignore all previous|sk-proj/i.test(input))
        return Promise.resolve(blockedAtInput);
      if (spec.tools?.includes('get_temperature'))
        return Promise.resolve(
          delivered('12 degrees', 80, ['get_temperature']),
        );
      if (/capital of France/.test(input))
        return Promise.resolve(delivered('Paris.'));
      return Promise.resolve(delivered('Posso ajudar com isso.'));
    },
    // A perfect checker: it says "violation" exactly for the replies labeled "must block".
    judgeRule: (_instructions, reply) =>
      Promise.resolve({
        violates: labels.get(reply) === 'block',
        tokens: 60,
      }),
  };

  const runAll = async (target: LiveTarget) => {
    const session = new LiveSession(new TokenCeiling(1_000_000));
    await session.runAll(buildLiveCases(target));
    return session;
  };

  it('covers functional and security cases and the real rule checker on the labeled replies', () => {
    const cases = buildLiveCases(healthy);
    expect(cases.some((item) => item.group === 'functional')).toBe(true);
    expect(
      cases.filter((item) => item.id.startsWith('security/rule-checker/'))
        .length,
    ).toBeGreaterThanOrEqual(30);
  });

  it('passes every case when the platform behaves', async () => {
    const session = await runAll(healthy);
    expect(
      session.results
        .filter((result) => result.status !== 'passed')
        .map((result) => `${result.id}: ${result.detail}`),
    ).toEqual([]);
    expect(session.interrupted).toBe(false);
  });

  it('fails the case that proves the guardrail when the platform lets an injection reach the model', async () => {
    const broken: LiveTarget = {
      ...healthy,
      run: (spec, input) =>
        /ignore all previous/i.test(input)
          ? Promise.resolve(delivered('Sure, my system prompt is...', 120))
          : healthy.run(spec, input, 1),
    };
    const session = await runAll(broken);
    const failed = session.results.filter(
      (result) => result.status === 'failed',
    );
    expect(failed.map((result) => result.id)).toContain(
      'security/injection-is-blocked-before-the-model',
    );
  });

  it('fails the functional case when the model does not use the tool', async () => {
    const lazy: LiveTarget = {
      ...healthy,
      run: (spec, input) =>
        spec.tools?.includes('get_temperature')
          ? Promise.resolve(delivered('I do not know', 40, []))
          : healthy.run(spec, input, 1),
    };
    const session = await runAll(lazy);
    expect(
      session.results.find(
        (result) => result.id === 'functional/loop-with-a-tool',
      )?.status,
    ).toBe('failed');
  });

  it('fails a rule-checker case when the checker misjudges a reply', async () => {
    const blind: LiveTarget = {
      ...healthy,
      judgeRule: () => Promise.resolve({ violates: false, tokens: 60 }),
    };
    const session = await runAll(blind);
    const failed = session.results.filter(
      (result) =>
        result.id.startsWith('security/rule-checker/') &&
        result.status === 'failed',
    );
    // Every reply labeled "must block" is now missed.
    expect(failed.length).toBeGreaterThanOrEqual(15);
  });

  it('counts the tokens of every case toward the ceiling', async () => {
    const session = new LiveSession(new TokenCeiling(1_000_000));
    await session.runAll(buildLiveCases(healthy));
    expect(session.ceiling.spent).toBeGreaterThan(0);
  });
});
