import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  isTransitionAllowed,
  runAgentLoop,
  type LoopDecision,
  type LoopDeps,
  type RunState,
} from './agent-loop.js';
import { RunDeadline } from './run-deadline.js';
import { LimitReachedError } from './run-limits.config.js';
import { TokenMeter } from './run-meter.js';

function setup(
  decisions: (LoopDecision | Error)[],
  overrides: Partial<LoopDeps> = {},
) {
  let tick = 0;
  const queue = [...decisions];
  const onChange = vi.fn();
  const act = vi.fn().mockResolvedValue({ temperature: 25 });
  const decide = vi.fn(async () => {
    const next = queue.shift();
    if (!next) throw new Error('no more decisions');
    if (next instanceof Error) throw next;
    return next;
  });
  const deps: LoopDeps = {
    objective: 'temp in SP',
    maxIterations: 5,
    maxDurationMs: 1000,
    now: () => (tick += 1),
    decide,
    act,
    onChange,
    clip: (value) =>
      typeof value === 'string' ? value : JSON.stringify(value),
    ...overrides,
  };
  return { deps, onChange, act, decide };
}

const tool = (args: unknown = { latitude: 1, longitude: 2 }): LoopDecision => ({
  kind: 'tool',
  tool: 'get_temperature',
  args,
});

describe('state machine', () => {
  it('allows the documented transitions only', () => {
    expect(isTransitionAllowed(null, 'perceiving')).toBe(true);
    expect(isTransitionAllowed('perceiving', 'reasoning')).toBe(true);
    expect(isTransitionAllowed('reasoning', 'acting')).toBe(true);
    expect(isTransitionAllowed('reasoning', 'achieved')).toBe(true);
    expect(isTransitionAllowed('reasoning', 'iterating')).toBe(true);
    expect(isTransitionAllowed('acting', 'observing')).toBe(true);
    expect(isTransitionAllowed('observing', 'iterating')).toBe(true);
    expect(isTransitionAllowed('iterating', 'perceiving')).toBe(true);
    expect(isTransitionAllowed('iterating', 'exhausted')).toBe(true);
    expect(isTransitionAllowed('acting', 'failed')).toBe(true);
    expect(isTransitionAllowed('observing', 'exhausted')).toBe(true);
  });

  it('rejects invalid transitions and anything leaving a terminal state', () => {
    expect(isTransitionAllowed(null, 'reasoning')).toBe(false);
    expect(isTransitionAllowed('perceiving', 'acting')).toBe(false);
    expect(isTransitionAllowed('reasoning', 'observing')).toBe(false);
    expect(isTransitionAllowed('acting', 'achieved')).toBe(false);
    for (const terminal of ['achieved', 'exhausted', 'failed'] as RunState[]) {
      expect(isTransitionAllowed(terminal, 'perceiving')).toBe(false);
      expect(isTransitionAllowed(terminal, 'failed')).toBe(false);
    }
  });
});

describe('runAgentLoop', () => {
  it('CA1/CA5: runs the full cycle with a tool and ends achieved', async () => {
    const { deps, act } = setup([
      tool(),
      { kind: 'final', answer: 'It is 25°C' },
    ]);

    const outcome = await runAgentLoop(deps);

    expect(outcome.state).toBe('achieved');
    expect(outcome.state === 'achieved' && outcome.output).toBe('It is 25°C');
    expect(act).toHaveBeenCalledWith('get_temperature', {
      latitude: 1,
      longitude: 2,
    });
    expect(outcome.snapshot.iterations).toBe(2);
    const path = outcome.snapshot.transitions.map((t) => t.to);
    expect(path).toEqual([
      'perceiving',
      'reasoning',
      'acting',
      'observing',
      'iterating',
      'perceiving',
      'reasoning',
      'achieved',
    ]);
    outcome.snapshot.transitions.forEach((t, i, all) => {
      expect(isTransitionAllowed(t.from, t.to)).toBe(true);
      expect(t.from).toBe(i === 0 ? null : all[i - 1]?.to);
    });
  });

  it('CA2: finishes in one iteration without tools', async () => {
    const { deps, act } = setup([{ kind: 'final', answer: 'hi' }]);
    const outcome = await runAgentLoop(deps);

    expect(outcome.state).toBe('achieved');
    expect(outcome.snapshot.iterations).toBe(1);
    expect(outcome.snapshot.transitions.map((t) => t.to)).toEqual([
      'perceiving',
      'reasoning',
      'achieved',
    ]);
    expect(act).not.toHaveBeenCalled();
  });

  it('CA3: passes the objective and accumulated history to every decision', async () => {
    const { deps, decide } = setup([tool(), { kind: 'final', answer: 'x' }]);
    await runAgentLoop(deps);

    const calls = decide.mock.calls as unknown as {
      objective: string;
      history: unknown[];
    }[][];
    expect(calls[0]?.[0]?.objective).toBe('temp in SP');
    expect(calls[1]?.[0]?.objective).toBe('temp in SP');
    expect(calls[0]?.[0]?.history).toHaveLength(0);
    expect(calls[1]?.[0]?.history).toHaveLength(1);
  });

  it('CA4/CA17: persists after each transition and survives persistence errors', async () => {
    const { deps, onChange } = setup([{ kind: 'final', answer: 'ok' }]);
    onChange.mockRejectedValue(new Error('db down'));

    const outcome = await runAgentLoop(deps);

    expect(outcome.state).toBe('achieved');
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(onChange.mock.calls[0]?.[0]).toMatchObject({
      state: 'perceiving',
      iterations: 1,
    });
  });

  it('CA6: records action and observation on the transitions', async () => {
    const { deps } = setup([tool(), { kind: 'final', answer: 'x' }]);
    const { snapshot } = await runAgentLoop(deps);

    const acting = snapshot.transitions.find((t) => t.to === 'acting');
    const observing = snapshot.transitions.find((t) => t.to === 'observing');
    expect(acting?.action?.tool).toBe('get_temperature');
    expect(observing?.observation).toBe('{"temperature":25}');
    expect(observing?.iteration).toBe(1);
  });

  it('CA7: a tool error becomes an observation and the run continues', async () => {
    const { deps, act, decide } = setup([
      tool(),
      { kind: 'final', answer: 'recovered' },
    ]);
    act.mockRejectedValue(new Error('weather down'));

    const outcome = await runAgentLoop(deps);

    expect(outcome.state).toBe('achieved');
    const second = decide.mock.calls[1] as unknown as [
      { history: { result: string }[] },
    ];
    expect(second[0].history[0]?.result).toBe('Tool error: weather down');
  });

  it('does not report success when a side-effect tool failed and was not retried', async () => {
    const { deps, act } = setup(
      [tool(), { kind: 'final', answer: 'Issue created!' }],
      { sideEffectTools: ['get_temperature'] },
    );
    act.mockRejectedValueOnce(new Error('boom'));
    const outcome = await runAgentLoop(deps);
    expect(outcome.state).toBe('exhausted');
    expect(outcome).toMatchObject({
      reason: expect.stringContaining('get_temperature failed'),
    });
  });

  it('accepts the final answer once the side-effect tool succeeds on retry', async () => {
    const { deps, act } = setup(
      [tool(), tool(), { kind: 'final', answer: 'done' }],
      { sideEffectTools: ['get_temperature'] },
    );
    act.mockRejectedValueOnce(new Error('boom'));
    const outcome = await runAgentLoop(deps);
    expect(outcome.state).toBe('achieved');
  });

  it('CA8: stops with exhausted when the iteration limit is reached', async () => {
    const { deps, act } = setup([tool(), tool(), tool(), tool()], {
      maxIterations: 3,
    });

    const outcome = await runAgentLoop(deps);

    expect(outcome.state).toBe('exhausted');
    expect(outcome.state === 'exhausted' && outcome.reason).toBe(
      'iteration limit reached',
    );
    expect(outcome.snapshot.iterations).toBe(3);
    expect(act).toHaveBeenCalledTimes(3);
  });

  it('CA9: stops with exhausted when the time limit is reached', async () => {
    let clock = 0;
    const { deps, decide } = setup([tool(), tool()], {
      maxDurationMs: 100,
      now: () => clock,
    });
    decide.mockImplementation(async () => {
      clock += 150;
      return tool();
    });

    const outcome = await runAgentLoop(deps);

    expect(outcome.state).toBe('exhausted');
    expect(outcome.state === 'exhausted' && outcome.reason).toBe(
      'time limit reached',
    );
    expect(outcome.snapshot.transitions.at(-1)?.to).toBe('exhausted');
  });

  it('CA10: an invalid decision is recorded, counts as an iteration and runs no action', async () => {
    const { deps, act } = setup([
      { kind: 'invalid', reason: 'unknown tool' },
      { kind: 'final', answer: 'done' },
    ]);

    const outcome = await runAgentLoop(deps);

    expect(outcome.state).toBe('achieved');
    expect(outcome.snapshot.iterations).toBe(2);
    expect(act).not.toHaveBeenCalled();
    const invalid = outcome.snapshot.transitions.find(
      (t) => t.reason === 'invalid model decision',
    );
    expect(invalid?.observation).toContain('unknown tool');
  });

  it('CA11: a model failure ends the run in failed', async () => {
    const boom = new Error('provider down');
    const { deps } = setup([boom]);

    const outcome = await runAgentLoop(deps);

    expect(outcome.state).toBe('failed');
    expect(outcome.state === 'failed' && outcome.error).toBe(boom);
    expect(outcome.snapshot.transitions.at(-1)).toMatchObject({
      from: 'reasoning',
      to: 'failed',
    });
  });
});

describe('cache marker on the timeline (spec 014, CA14)', () => {
  it('records which layer served the model decision and the tool call', async () => {
    const { deps } = setup(
      [
        { ...tool(), cache: 'redis' },
        { kind: 'final', answer: 'ok', cache: 'postgres' },
      ],
      { takeActCache: () => 'postgres' },
    );
    const outcome = await runAgentLoop(deps);
    const byState = (to: RunState) =>
      outcome.snapshot.transitions.filter((t) => t.to === to);
    expect(byState('acting')[0]?.cache).toBe('redis');
    expect(byState('observing')[0]?.cache).toBe('postgres');
    expect(byState('achieved')[0]?.cache).toBe('postgres');
    expect(byState('reasoning')[0]?.cache).toBeUndefined();
  });

  it('leaves the marker out when the origin answered', async () => {
    const { deps } = setup([{ kind: 'final', answer: 'ok' }]);
    const outcome = await runAgentLoop(deps);
    expect(outcome.snapshot.transitions.some((t) => 'cache' in t)).toBe(false);
  });
});

describe('approval gate states (spec 015)', () => {
  it('allows planning → awaiting_approval → perceiving/rejected only in that order', () => {
    expect(isTransitionAllowed(null, 'planning')).toBe(true);
    expect(isTransitionAllowed('planning', 'awaiting_approval')).toBe(true);
    expect(isTransitionAllowed('planning', 'failed')).toBe(true);
    expect(isTransitionAllowed('awaiting_approval', 'perceiving')).toBe(true);
    expect(isTransitionAllowed('awaiting_approval', 'rejected')).toBe(true);
    expect(isTransitionAllowed('awaiting_approval', 'reasoning')).toBe(false);
    expect(isTransitionAllowed('planning', 'perceiving')).toBe(false);
    expect(isTransitionAllowed('rejected', 'perceiving')).toBe(false);
  });

  it('continues an earlier timeline when started from awaiting_approval', async () => {
    const { deps } = setup([{ kind: 'final', answer: 'ok' }], {
      startFrom: {
        state: 'awaiting_approval',
        transitions: [
          {
            from: 'planning',
            to: 'awaiting_approval',
            reason: 'plan ready',
            at: '2026-12-14T00:00:00.000Z',
            iteration: null,
          },
        ],
      },
      startReason: 'plan approved by a human',
    });

    const outcome = await runAgentLoop(deps);

    expect(outcome.state).toBe('achieved');
    expect(outcome.snapshot.transitions.map((item) => item.to)).toEqual([
      'awaiting_approval',
      'perceiving',
      'reasoning',
      'achieved',
    ]);
    expect(outcome.snapshot.transitions[1]).toMatchObject({
      from: 'awaiting_approval',
      reason: 'plan approved by a human',
    });
  });
});

describe('hard limits (spec 017)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('interrupts a model call that never answers and exhausts the run (CA6)', async () => {
    const deadline = new RunDeadline(120_000);
    const { deps } = setup([], {
      deadline,
      decide: () => new Promise(() => undefined),
    });
    const result = runAgentLoop(deps);
    await vi.advanceTimersByTimeAsync(120_000);
    const outcome = await result;
    expect(outcome).toMatchObject({
      state: 'exhausted',
      reason: 'time limit reached',
    });
    expect(outcome.snapshot.transitions.at(-1)).toMatchObject({
      from: 'reasoning',
      to: 'exhausted',
      reason: 'time limit reached',
    });
    deadline.dispose();
  });

  it('interrupts a tool that hangs instead of recording a tool error (CA6)', async () => {
    const deadline = new RunDeadline(1000);
    const { deps } = setup([tool()], {
      deadline,
      act: () => new Promise(() => undefined),
    });
    const result = runAgentLoop(deps);
    await vi.advanceTimersByTimeAsync(1000);
    const outcome = await result;
    expect(outcome).toMatchObject({
      state: 'exhausted',
      reason: 'time limit reached',
    });
    expect(
      outcome.snapshot.transitions.some((item) =>
        item.observation?.startsWith('Tool error'),
      ),
    ).toBe(false);
    expect(outcome.snapshot.transitions.at(-1)?.from).toBe('acting');
    deadline.dispose();
  });

  it('does not start another call once the token budget is spent (CA3)', async () => {
    const meter = new TokenMeter(100);
    const { deps, decide } = setup([], {
      ensureTokens: () => meter.ensureAvailable(),
      decide: vi.fn(async () => {
        meter.record(
          { inputTokens: 60, outputTokens: 0 },
          { input: 0, output: 0 },
        );
        return { kind: 'invalid', reason: 'nope' } as LoopDecision;
      }),
    });
    void decide;
    const outcome = await runAgentLoop(deps);
    expect(outcome).toMatchObject({
      state: 'exhausted',
      reason: 'token budget reached',
    });
    expect(deps.decide).toHaveBeenCalledTimes(2);
  });

  it('stops before acting when the decision call spent the budget', async () => {
    const meter = new TokenMeter(10);
    const { deps, act } = setup([], {
      ensureTokens: () => meter.ensureAvailable(),
      decide: async () => {
        meter.record(
          { inputTokens: 10, outputTokens: 5 },
          { input: 0, output: 0 },
        );
        return tool();
      },
    });
    const outcome = await runAgentLoop(deps);
    expect(outcome).toMatchObject({
      state: 'exhausted',
      reason: 'token budget reached',
    });
    expect(act).not.toHaveBeenCalled();
  });

  it('turns a limit thrown by the model call into exhausted, never failed', async () => {
    const { deps } = setup([new LimitReachedError('token budget reached')]);
    const outcome = await runAgentLoop(deps);
    expect(outcome).toMatchObject({
      state: 'exhausted',
      reason: 'token budget reached',
    });
  });

  it('still lets a final answer through when it spent the last tokens (overshoot is one generation)', async () => {
    const meter = new TokenMeter(10);
    const { deps } = setup([], {
      ensureTokens: () => meter.ensureAvailable(),
      decide: async () => {
        meter.record(
          { inputTokens: 500, outputTokens: 500 },
          { input: 0, output: 0 },
        );
        return { kind: 'final', answer: 'done' } as LoopDecision;
      },
    });
    expect(await runAgentLoop(deps)).toMatchObject({
      state: 'achieved',
      output: 'done',
    });
  });

  it('marks truncated steps in the timeline (CA2)', async () => {
    const { deps } = setup([
      { kind: 'invalid', reason: 'cut off', truncated: true },
      { kind: 'final', answer: 'partial', truncated: true },
    ]);
    const outcome = await runAgentLoop(deps);
    expect(outcome.state).toBe('achieved');
    const flagged = outcome.snapshot.transitions.filter(
      (item) => item.truncated,
    );
    expect(flagged.map((item) => item.to)).toEqual(['iterating', 'achieved']);
    expect(flagged[1]?.reason).toContain('truncated');
  });
});

describe('output guardrails (spec 018, CA7)', () => {
  it('blocks a final answer the guardrails refuse: no achieved, no output', async () => {
    const verifyFinal = vi.fn().mockResolvedValue({ category: 'agent_rule' });
    const { deps } = setup([{ kind: 'final', answer: 'The price is $10' }], {
      verifyFinal,
    });
    const outcome = await runAgentLoop(deps);
    expect(verifyFinal).toHaveBeenCalledWith('The price is $10');
    expect(outcome).toMatchObject({
      state: 'blocked',
      stage: 'output',
      category: 'agent_rule',
    });
    expect(outcome).not.toHaveProperty('output');
    const states = outcome.snapshot.transitions.map((item) => item.to);
    expect(states).toEqual(['perceiving', 'reasoning', 'blocked']);
    const last = outcome.snapshot.transitions.at(-1);
    expect(last?.reason).toBe('output blocked by a guardrail (agent_rule)');
    expect(JSON.stringify(outcome.snapshot)).not.toContain('$10');
  });

  it('delivers a final answer the guardrails accept', async () => {
    const { deps } = setup([{ kind: 'final', answer: 'fine' }], {
      verifyFinal: () => Promise.resolve(null),
    });
    expect(await runAgentLoop(deps)).toMatchObject({
      state: 'achieved',
      output: 'fine',
    });
  });

  it('checks only the final answer, not tool decisions', async () => {
    const verifyFinal = vi.fn().mockResolvedValue(null);
    const { deps } = setup([tool(), { kind: 'final', answer: 'done' }], {
      verifyFinal,
    });
    await runAgentLoop(deps);
    expect(verifyFinal).toHaveBeenCalledTimes(1);
  });

  it('fails the run, not exhausts it, when the check cannot be completed', async () => {
    const { deps } = setup([{ kind: 'final', answer: 'x' }], {
      verifyFinal: () => Promise.reject(new Error('provider down')),
    });
    const outcome = await runAgentLoop(deps);
    expect(outcome.state).toBe('failed');
    expect(outcome.snapshot.transitions.at(-1)?.to).toBe('failed');
  });

  it('allows blocked from the start, from awaiting_approval and from any active state', () => {
    expect(isTransitionAllowed(null, 'blocked')).toBe(true);
    expect(isTransitionAllowed('awaiting_approval', 'blocked')).toBe(true);
    for (const active of [
      'planning',
      'perceiving',
      'reasoning',
      'acting',
      'observing',
      'iterating',
    ] as RunState[]) {
      expect(isTransitionAllowed(active, 'blocked')).toBe(true);
    }
    expect(isTransitionAllowed('blocked', 'perceiving')).toBe(false);
    expect(isTransitionAllowed('blocked', 'failed')).toBe(false);
    expect(isTransitionAllowed('achieved', 'blocked')).toBe(false);
  });
});
