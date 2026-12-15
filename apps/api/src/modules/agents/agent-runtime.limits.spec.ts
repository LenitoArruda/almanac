import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentRecord } from './agent.types.js';
import { AgentMemoryService } from './agent-memory.service.js';
import { InMemoryAgentRuns } from './agent-runs.store.fake.js';
import { FakeMemoryStore } from './memory-store.fake.js';
import { RunAdmission } from './run-admission.js';
import { makeCache } from '../cache/cache.fakes.js';

const generate = vi.fn();
vi.mock('@mastra/core/agent', async () => {
  const { mockAgentClass } = await import('./agent-model.testing.js');
  return { Agent: mockAgentClass(() => generate) };
});

const { AgentRuntimeService } = await import('./agent-runtime.service.js');

const OWNER = '99999999-9999-4999-8999-999999999999';
const agent: AgentRecord = {
  id: '11111111-1111-4111-8111-111111111111',
  ownerId: OWNER,
  name: 'A',
  description: null,
  instructions: 'i',
  trigger: null,
  model: 'openai/gpt-4.1-mini',
  temperature: 0.4,
  status: 'active',
  tools: [],
  executionMode: 'single_shot',
  maxIterations: 10,
  requiresApproval: false,
  createdAt: new Date(),
  updatedAt: new Date(),
};
const loopAgent: AgentRecord = {
  ...agent,
  executionMode: 'loop',
  tools: ['get_temperature'],
};
const planAgent: AgentRecord = { ...agent, requiresApproval: true };

const usage = (inputTokens: number, outputTokens: number) => ({
  inputTokens,
  outputTokens,
  totalTokens: inputTokens + outputTokens,
});
const tool = (name = 'get_temperature') => ({
  text: JSON.stringify({
    action: 'tool',
    tool: name,
    args: { latitude: 1, longitude: 2 },
  }),
});

function setup(env: NodeJS.ProcessEnv = {}) {
  const runs = new InMemoryAgentRuns();
  const securityLog = { event: vi.fn() };
  const admission = new RunAdmission({ env });
  const agents = { findById: vi.fn() };
  const service = new AgentRuntimeService(
    runs as never,
    agents as never,
    new AgentMemoryService(new FakeMemoryStore() as never) as never,
    undefined,
    undefined,
    undefined,
    admission,
    securityLog as never,
  );
  return { runs, securityLog, admission, agents, service };
}

beforeEach(() => {
  generate.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('tokens per generation and truncation (CA2)', () => {
  it('caps every generation and lets it be aborted', async () => {
    const { service } = setup({ RUN_MAX_OUTPUT_TOKENS: '300' });
    generate.mockResolvedValue({ text: 'ok', usage: usage(10, 2) });
    await service.run(agent, 'hi');
    const options = generate.mock.calls[0]?.[1] as {
      modelSettings: { maxOutputTokens: number };
      abortSignal: AbortSignal;
    };
    expect(options.modelSettings.maxOutputTokens).toBe(300);
    expect(options.abortSignal).toBeInstanceOf(AbortSignal);
  });

  it('flags a single-shot answer cut by the limit: succeeds, never silently', async () => {
    const { service, runs } = setup();
    generate.mockResolvedValue({
      text: 'The answer is cut off',
      finishReason: 'length',
    });
    await expect(service.run(agent, 'hi')).resolves.toBe(
      'The answer is cut off',
    );
    const run = runs.last();
    expect(run?.outputTruncated).toBe(true);
    expect(run?.transitions.at(-1)).toMatchObject({
      to: 'achieved',
      truncated: true,
    });
    expect(run?.transitions.at(-1)?.reason).toContain('truncated');
  });

  it('does not mark a normal answer as truncated', async () => {
    const { service, runs } = setup();
    generate.mockResolvedValue({ text: 'fine', finishReason: 'stop' });
    await service.run(agent, 'hi');
    expect(runs.last()?.outputTruncated).toBe(false);
  });

  it('in loop mode a cut-off reply is an invalid decision, flagged, and the loop goes on', async () => {
    const { service, runs } = setup();
    generate
      .mockResolvedValueOnce({
        text: '{"action":"final","answ',
        finishReason: 'length',
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({ action: 'final', answer: 'short' }),
        finishReason: 'stop',
      });
    await expect(service.run(loopAgent, 'hi')).resolves.toBe('short');
    const run = runs.last();
    expect(run?.outputTruncated).toBe(true);
    expect(run?.transitions.find((item) => item.truncated)).toMatchObject({
      to: 'iterating',
      reason: 'invalid model decision',
    });
  });

  it('never caches a truncated reply', async () => {
    const runs = new InMemoryAgentRuns();
    const { cache } = makeCache();
    const service = new AgentRuntimeService(
      runs as never,
      { findById: vi.fn() } as never,
      new AgentMemoryService(new FakeMemoryStore() as never) as never,
      undefined,
      cache,
    );
    generate.mockResolvedValue({ text: 'cut', finishReason: 'length' });
    await service.run(agent, 'hi');
    await service.run(agent, 'hi');
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('fails a plan that was cut off: a human cannot approve half a plan', async () => {
    const { service, runs } = setup();
    generate.mockResolvedValue({ text: '1. Step', finishReason: 'length' });
    await expect(service.run(planAgent, 'hi')).rejects.toThrow('cut off');
    const run = runs.last();
    expect(run?.status).toBe('failed');
    expect(run?.outputTruncated).toBe(true);
  });
});

describe('token accounting (CA4)', () => {
  it('records the tokens reported by the provider', async () => {
    const { service, runs } = setup();
    generate.mockResolvedValue({ text: 'ok', totalUsage: usage(120, 30) });
    await service.run(agent, 'hi');
    expect(runs.last()).toMatchObject({
      inputTokens: 120,
      outputTokens: 30,
      tokensEstimated: false,
    });
  });

  it('adds up every call of a loop run', async () => {
    const { service, runs } = setup();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ current: { temperature_2m: 20 } })),
        ),
    );
    generate
      .mockResolvedValueOnce({ ...tool(), totalUsage: usage(100, 20) })
      .mockResolvedValueOnce({
        text: JSON.stringify({ action: 'final', answer: 'ok' }),
        totalUsage: usage(150, 10),
      });
    await service.run(loopAgent, 'hi');
    expect(runs.last()).toMatchObject({ inputTokens: 250, outputTokens: 30 });
  });

  it('estimates conservatively and says so when the provider reports nothing', async () => {
    const { service, runs } = setup();
    generate.mockResolvedValue({ text: 'a'.repeat(30) });
    await service.run(agent, 'b'.repeat(60));
    const run = runs.last();
    expect(run?.tokensEstimated).toBe(true);
    expect(run?.outputTokens).toBe(10);
    // instructions + input, at 3 characters per token.
    expect(run?.inputTokens).toBe(
      Math.ceil((agent.instructions.length + 60) / 3),
    );
  });

  it('records the tokens of a failed run too', async () => {
    const { service, runs } = setup();
    generate.mockRejectedValue(new Error('boom'));
    await expect(service.run(agent, 'hi')).rejects.toThrow();
    expect(runs.last()?.status).toBe('failed');
    expect(runs.last()?.inputTokens).not.toBeNull();
  });

  it('counts nothing for a reply served from the cache', async () => {
    const runs = new InMemoryAgentRuns();
    const { cache } = makeCache();
    const service = new AgentRuntimeService(
      runs as never,
      { findById: vi.fn() } as never,
      new AgentMemoryService(new FakeMemoryStore() as never) as never,
      undefined,
      cache,
    );
    generate.mockResolvedValue({ text: 'ok', totalUsage: usage(100, 20) });
    await service.run(agent, 'same');
    await service.run(agent, 'same');
    expect(generate).toHaveBeenCalledTimes(1);
    const [first, second] = [...runs.runs.values()];
    expect(first?.inputTokens).toBe(100);
    expect(second?.inputTokens).toBe(0);
    expect(second?.outputTokens).toBe(0);
  });
});

describe('token budget per run (CA3)', () => {
  it('starts no new model call once the budget is reached and exhausts the run', async () => {
    const { service, runs } = setup({ RUN_TOKEN_BUDGET: '1000' });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ current: { temperature_2m: 20 } })),
        ),
    );
    generate.mockResolvedValue({ ...tool(), totalUsage: usage(400, 100) });
    await expect(service.run(loopAgent, 'hi')).rejects.toThrow(
      'token budget reached',
    );
    // 500 + 500 = 1000 reaches the budget: the third call never starts.
    expect(generate).toHaveBeenCalledTimes(2);
    const run = runs.last();
    expect(run).toMatchObject({
      status: 'failed',
      state: 'exhausted',
      error: 'token budget reached',
      inputTokens: 800,
      outputTokens: 200,
    });
  });

  it('overshoots by at most one generation', async () => {
    // The last generation may cross the budget; the guardrail check of the
    // answer (spec 018) still needs budget left, so here it is delivered.
    const { service, runs } = setup({ RUN_TOKEN_BUDGET: '8000' });
    generate.mockResolvedValue({
      text: JSON.stringify({ action: 'final', answer: 'big' }),
      totalUsage: usage(5000, 2048),
    });
    await expect(service.run(loopAgent, 'hi')).resolves.toBe('big');
    expect(generate).toHaveBeenCalledTimes(1);
    expect(runs.last()?.inputTokens).toBe(5000);
  });

  it('does not deliver an answer that spent the whole budget: it could not be verified (spec 018, CA10)', async () => {
    const { service, runs } = setup({ RUN_TOKEN_BUDGET: '100' });
    generate.mockResolvedValue({
      text: JSON.stringify({ action: 'final', answer: 'big' }),
      totalUsage: usage(5000, 2048),
    });
    await expect(service.run(loopAgent, 'hi')).rejects.toThrow(
      'could not be verified',
    );
    expect(generate).toHaveBeenCalledTimes(1);
    expect(runs.last()).toMatchObject({
      status: 'failed',
      state: 'failed',
      output: null,
    });
  });

  it('counts the calls of the openai tool in the same budget', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    const { service, runs } = setup({ RUN_TOKEN_BUDGET: '1000' });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            model: 'gpt',
            choices: [{ message: { content: 'delegated' } }],
            usage: {
              total_tokens: 900,
              prompt_tokens: 800,
              completion_tokens: 100,
            },
          }),
        ),
      ),
    );
    generate
      .mockResolvedValueOnce({
        text: JSON.stringify({
          action: 'tool',
          tool: 'openai',
          args: { prompt: 'ask' },
        }),
        totalUsage: usage(60, 40),
      })
      .mockResolvedValue({
        text: JSON.stringify({ action: 'final', answer: 'never asked' }),
        totalUsage: usage(1, 1),
      });
    await expect(
      service.run({ ...loopAgent, tools: ['openai'] }, 'hi'),
    ).rejects.toThrow('token budget reached');
    // 100 from the model + 900 from the tool = 1000: no second model call.
    expect(generate).toHaveBeenCalledTimes(1);
    expect(runs.last()).toMatchObject({ inputTokens: 860, outputTokens: 140 });
  });

  it('counts the plan generation and gives the approved run a whole new budget (CA7)', async () => {
    const { service, runs } = setup({ RUN_TOKEN_BUDGET: '1000' });
    generate.mockResolvedValueOnce({
      text: '1. Answer.',
      totalUsage: usage(500, 400),
    });
    const pending = await service.run(planAgent, 'do it');
    expect(pending).toMatchObject({ pending: true });
    const run = runs.last();
    expect(run).toMatchObject({
      status: 'awaiting_approval',
      inputTokens: 500,
      outputTokens: 400,
    });

    // 900 spent while planning: an execution that shared the budget would be refused.
    generate.mockResolvedValueOnce({
      text: 'done',
      totalUsage: usage(600, 100),
    });
    await expect(
      service.approve(planAgent, run?.id ?? '', OWNER),
    ).resolves.toBe('done');
    // The history shows the plan and the execution together.
    expect(runs.last()).toMatchObject({
      status: 'succeeded',
      inputTokens: 1100,
      outputTokens: 500,
    });
  });
});

describe('hard time limit (CA6, CA7, CA9)', () => {
  beforeEach(() => vi.useFakeTimers());

  it('defaults to 120 s and interrupts a single-shot model call that never answers', async () => {
    const { service, runs } = setup();
    let signal: AbortSignal | undefined;
    generate.mockImplementation(
      (_input: unknown, options: { abortSignal: AbortSignal }) => {
        signal = options.abortSignal;
        return new Promise(() => undefined);
      },
    );
    const started = Date.now();
    const result = service.run(agent, 'hi').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(119_999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toMatchObject({ message: 'time limit reached' });
    expect(signal?.aborted).toBe(true);
    const run = runs.last();
    expect(run).toMatchObject({
      status: 'failed',
      state: 'exhausted',
      error: 'time limit reached',
    });
    // Within the limit plus the 5 s tolerance.
    expect(Date.now() - started).toBeLessThanOrEqual(125_000);
    expect(run?.durationMs).toBeLessThanOrEqual(125_000);
  });

  it('honors AGENT_LOOP_MAX_DURATION_MS', async () => {
    const { service } = setup({ AGENT_LOOP_MAX_DURATION_MS: '5000' });
    generate.mockReturnValue(new Promise(() => undefined));
    const result = service.run(agent, 'hi').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await result).toMatchObject({ message: 'time limit reached' });
  });

  it('falls back to 120 s when the variable is invalid', async () => {
    const { service } = setup({ AGENT_LOOP_MAX_DURATION_MS: '-1' });
    generate.mockReturnValue(new Promise(() => undefined));
    const result = service.run(agent, 'hi').catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(119_999);
    let settled = false;
    void result.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toMatchObject({ message: 'time limit reached' });
  });

  it('interrupts a tool that hangs and does not record it as a tool error', async () => {
    const { service, runs } = setup();
    let toolSignal: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        toolSignal = init?.signal ?? undefined;
        return new Promise(() => undefined);
      }),
    );
    generate.mockResolvedValue({ ...tool(), totalUsage: usage(10, 5) });
    const result = service
      .run(loopAgent, 'hi')
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(await result).toMatchObject({ message: 'time limit reached' });
    expect(toolSignal).toBeDefined();
    const run = runs.last();
    expect(run).toMatchObject({
      state: 'exhausted',
      error: 'time limit reached',
    });
    expect(run?.transitions.at(-1)?.from).toBe('acting');
  });

  it('interrupts the planning phase too, ending exhausted', async () => {
    const { service, runs } = setup();
    generate.mockReturnValue(new Promise(() => undefined));
    const result = service
      .run(planAgent, 'hi')
      .catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(await result).toMatchObject({ message: 'time limit reached' });
    expect(runs.last()).toMatchObject({
      status: 'failed',
      state: 'exhausted',
      error: 'time limit reached',
    });
    expect(runs.last()?.transitions.at(-1)).toMatchObject({
      from: 'planning',
      to: 'exhausted',
    });
  });

  it('does not count the wait for a human decision: the approved run gets the whole time', async () => {
    const { service, runs } = setup();
    generate.mockResolvedValueOnce({
      text: '1. Answer.',
      totalUsage: usage(5, 5),
    });
    await service.run(planAgent, 'do it');
    const run = runs.last();

    // Ten minutes pass before the human approves.
    await vi.advanceTimersByTimeAsync(10 * 60_000);

    let signal: AbortSignal | undefined;
    generate.mockImplementationOnce(
      async (_input: unknown, options: { abortSignal: AbortSignal }) => {
        signal = options.abortSignal;
        await new Promise((resolve) => setTimeout(resolve, 100_000));
        return {
          text: 'late but fine',
          totalUsage: usage(5, 5),
        };
      },
    );
    const approved = service.approve(planAgent, run?.id ?? '', OWNER);
    await vi.advanceTimersByTimeAsync(100_000);
    await expect(approved).resolves.toBe('late but fine');
    expect(signal?.aborted).toBe(false);
  });
});

describe('frequency of runs that nobody waits on (CA5)', () => {
  it('drops a cron run over the simultaneity limit, with a security event and no run', async () => {
    const { service, runs, admission, securityLog } = setup({
      RUN_MAX_CONCURRENT: '1',
    });
    admission.acquire('someone-else');
    const held = admission.acquire(OWNER);
    await service.invoke(agent, { source: 'cron' });
    expect(generate).not.toHaveBeenCalled();
    expect(runs.runs.size).toBe(0);
    expect(securityLog.event).toHaveBeenCalledWith('run_limit_exceeded', {
      accountId: OWNER,
      reason: 'concurrent_runs:cron',
    });
    held.release();
    generate.mockResolvedValue({ text: 'ok', totalUsage: usage(1, 1) });
    await service.invoke(agent, { source: 'cron' });
    expect(runs.runs.size).toBe(1);
  });

  it('frees the slot when a cron run ends, even if it fails', async () => {
    const { service, admission } = setup({ RUN_MAX_CONCURRENT: '1' });
    generate.mockRejectedValue(new Error('boom'));
    await expect(service.invoke(agent, { source: 'cron' })).rejects.toThrow();
    expect(() => admission.acquire(OWNER)).not.toThrow();
  });

  it('drops a chained run over a limit and records the event', async () => {
    const { service, runs, admission, agents, securityLog } = setup({
      RUN_MAX_CONCURRENT: '1',
    });
    const target: AgentRecord = {
      ...agent,
      id: '22222222-2222-4222-8222-222222222222',
    };
    agents.findById.mockResolvedValue(target);
    admission.acquire(OWNER);
    const source: AgentRecord = {
      ...agent,
      trigger: { agent: { enabled: true, agentId: target.id } },
    };
    await service.triggerNextAgent(source, 'output', 0);
    expect(runs.runs.size).toBe(0);
    expect(securityLog.event).toHaveBeenCalledWith('run_limit_exceeded', {
      accountId: OWNER,
      reason: 'concurrent_runs:agent',
    });
  });

  it('does not chain an output larger than the input limit', async () => {
    const { service, runs, agents, securityLog } = setup({
      RUN_MAX_INPUT_CHARS: '50',
    });
    agents.findById.mockResolvedValue({
      ...agent,
      id: '22222222-2222-4222-8222-222222222222',
    });
    const source: AgentRecord = {
      ...agent,
      trigger: {
        agent: {
          enabled: true,
          agentId: '22222222-2222-4222-8222-222222222222',
        },
      },
    };
    await service.triggerNextAgent(source, 'x'.repeat(51), 0);
    expect(runs.runs.size).toBe(0);
    expect(securityLog.event).toHaveBeenCalledWith('run_limit_exceeded', {
      accountId: OWNER,
      reason: 'input_too_large:agent',
    });
  });
});
