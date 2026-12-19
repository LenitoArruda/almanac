import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRuntimeService } from '../src/modules/agents/agent-runtime.service.js';
import type { AgentRecord } from '../src/modules/agents/agent.types.js';
import {
  DEFAULT_RUN_LIMITS,
  readRunLimits,
  TIME_LIMIT_TOLERANCE_MS,
} from '../src/modules/agents/run-limits.config.js';
import {
  MINUTES,
  createEvalApp,
  signUpAndLogin,
  type EvalApp,
} from './harness.js';

// Spec 017, CA10: deterministic checks of the cost and time limits. The model
// is simulated (no cost, no network) and time is controlled: the limiter uses
// the harness clock and the 120 s limit runs under fake timers.
const generate = vi.fn();
vi.mock('@mastra/core/agent', async () => {
  const { mockAgentClass } =
    await import('../src/modules/agents/agent-model.testing.js');
  return { Agent: mockAgentClass(() => generate) };
});

type Reply = {
  text: string;
  totalUsage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  finishReason?: string;
};
const usage = (inputTokens: number, outputTokens: number) => ({
  inputTokens,
  outputTokens,
  totalTokens: inputTokens + outputTokens,
});
const reply = (text: string, tokens = usage(100, 20)): Reply => ({
  text,
  totalUsage: tokens,
});
const toolCall = (tokens = usage(100, 20)): Reply =>
  reply(
    JSON.stringify({
      action: 'tool',
      tool: 'get_temperature',
      args: { latitude: 1, longitude: 2 },
    }),
    tokens,
  );
const hangForever = () => new Promise<never>(() => undefined);

type Account = { cookie: string; id: string };

describe('run limits', () => {
  let env: EvalApp;
  let a: Account;
  let agentId: string;
  let token: string;

  const as = (account: Account) => ({
    post: (url: string) =>
      request(env.http()).post(url).set('Cookie', account.cookie),
    get: (url: string) =>
      request(env.http()).get(url).set('Cookie', account.cookie),
  });
  const run = (input: unknown, extra: object = {}) =>
    as(a)
      .post(`/agents/${agentId}/run`)
      .send({ input, ...extra });
  const webhook = (body: unknown = {}) =>
    request(env.http())
      .post(`/webhooks/agents/${token}`)
      .send(body as object);

  async function boot(
    limits: NodeJS.ProcessEnv = {},
    options: { realRuntime?: boolean; agent?: object } = {},
  ) {
    env = await createEvalApp({
      env: limits,
      realRuntime: options.realRuntime,
    });
    a = await signUpAndLogin(env, 'limits@example.com');
    const created = await as(a)
      .post('/agents')
      .send({
        name: 'Limited',
        instructions: 'Help',
        status: 'active',
        trigger: { webhook: { enabled: true } },
        ...options.agent,
      })
      .expect(201);
    agentId = (created.body as { id: string }).id;
    token = env.agents.agents.get(agentId)?.trigger?.webhook?.token ?? '';
  }

  beforeEach(() => {
    generate.mockReset();
  });
  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    await env.close();
  });

  describe('input size (CA1)', () => {
    beforeEach(() => boot());

    it('refuses a field over 20,000 characters with 400, before any model call', async () => {
      const response = await run('x'.repeat(20_001)).expect(400);
      expect(
        (response.body as { errors: { path: string }[] }).errors[0]?.path,
      ).toBe('input');
      await run('ok', {
        history: [{ role: 'user', content: 'y'.repeat(20_001) }],
      }).expect(400);
      expect(env.runtime.runs).toEqual([]);
    });

    it('refuses input plus history over 60,000 characters with 400', async () => {
      const turn = { role: 'user', content: 'y'.repeat(20_000) };
      await run('z'.repeat(20_000), { history: [turn, turn, turn] }).expect(
        400,
      );
      expect(env.runtime.runs).toEqual([]);
    });

    it('accepts exactly the limits', async () => {
      const turn = { role: 'user', content: 'y'.repeat(20_000) };
      await run('z'.repeat(20_000), { history: [turn, turn] }).expect(200);
    });

    it('refuses a webhook payload over the limit with 413 and creates no run', async () => {
      await webhook({ text: 'x'.repeat(20_001) }).expect(413);
      expect(env.runtime.invocations).toEqual([]);
      await webhook({ text: 'small' }).expect(202);
      expect(env.runtime.invocations).toHaveLength(1);
    });
  });

  describe('frequency and simultaneity (CA5)', () => {
    beforeEach(() => boot());

    it('answers 429 to the 6th simultaneous run of an account and accepts again afterwards', async () => {
      env.runtime.hold = true;
      const inFlight = Array.from({ length: 5 }, () =>
        run('hi').then((r) => r),
      );
      await vi.waitFor(() => expect(env.runtime.held).toBe(5));
      await run('hi').expect(429);
      await webhook({}).expect(429);
      env.runtime.finishAll();
      await Promise.all(inFlight);
      env.runtime.hold = false;
      await run('hi').expect(200);
    });

    it('answers 429 from the 31st run started in a minute and recovers in the next minute', async () => {
      for (let i = 0; i < 30; i += 1) await run('hi').expect(200);
      await run('hi').expect(429);
      env.advance(MINUTES);
      await run('hi').expect(200);
    });

    it('answers 429 to the 11th call to one webhook in a minute, creating no run', async () => {
      // Spread the calls so the per-account limit of 30 runs is not what trips.
      for (let i = 0; i < 10; i += 1) await webhook({ n: i }).expect(202);
      await webhook({ n: 11 }).expect(429);
      expect(env.runtime.invocations).toHaveLength(10);
      env.advance(MINUTES);
      await webhook({ n: 12 }).expect(202);
    });

    it('does not count a run waiting for approval as running', async () => {
      env.runtime.parkForApproval = true;
      for (let i = 0; i < 8; i += 1) await run('hi').expect(202);
    });

    it('records refusals in the security log without any content', async () => {
      env.runtime.hold = true;
      const inFlight = Array.from({ length: 5 }, () =>
        run('secret prompt').then((r) => r),
      );
      await vi.waitFor(() => expect(env.runtime.held).toBe(5));
      await run('secret prompt').expect(429);
      env.runtime.finishAll();
      await Promise.all(inFlight);
      expect(env.securityEvents).toEqual([
        {
          type: 'run_limit_exceeded',
          fields: { accountId: a.id, reason: 'concurrent_runs:manual' },
        },
      ]);
      expect(JSON.stringify(env.securityEvents)).not.toContain('secret prompt');
    });

    it('drops cron and chain runs over the limit, with a security event and no run', async () => {
      await env.close();
      await boot({ RUN_MAX_PER_MINUTE: '1' }, { realRuntime: true });
      const runtime = env.get(AgentRuntimeService);
      const agent = env.agents.agents.get(agentId) as AgentRecord;
      generate.mockResolvedValue(reply('ok'));

      await runtime.invoke(agent, { source: 'cron' });
      expect(env.runs.runs.size).toBe(1);
      await runtime.invoke(agent, { source: 'cron' });
      expect(env.runs.runs.size).toBe(1);

      env.agents.agents.set('target', { ...agent, id: 'target' });
      await runtime.triggerNextAgent(
        { ...agent, trigger: { agent: { enabled: true, agentId: 'target' } } },
        'output',
        0,
      );
      expect(env.runs.runs.size).toBe(1);
      expect(env.securityEvents.map((event) => event.fields)).toEqual([
        { accountId: a.id, reason: 'runs_per_minute:cron' },
        { accountId: a.id, reason: 'runs_per_minute:agent' },
      ]);
    });
  });

  describe('tokens (CA2, CA3, CA4)', () => {
    it('caps each generation and flags a cut-off one in the run history', async () => {
      await boot({}, { realRuntime: true });
      generate.mockResolvedValue({
        text: 'half an ans',
        finishReason: 'length',
        totalUsage: usage(50, 2048),
      });
      const options = () =>
        generate.mock.calls[0]?.[1] as {
          modelSettings: { maxOutputTokens: number };
        };
      const response = await run('hi').expect(200);
      expect((response.body as { output: string }).output).toBe('half an ans');
      expect(options().modelSettings.maxOutputTokens).toBe(
        DEFAULT_RUN_LIMITS.maxOutputTokens,
      );
      const history = (await as(a).get(`/agents/${agentId}/runs`).expect(200))
        .body as {
        outputTruncated: boolean;
      }[];
      expect(history[0]?.outputTruncated).toBe(true);
    });

    it('records the tokens of every run in the history', async () => {
      await boot({}, { realRuntime: true });
      generate.mockResolvedValue(reply('fine', usage(321, 45)));
      await run('hi').expect(200);
      const history = (await as(a).get(`/agents/${agentId}/runs`).expect(200))
        .body as Record<string, unknown>[];
      expect(history[0]).toMatchObject({
        inputTokens: 321,
        outputTokens: 45,
        tokensEstimated: false,
      });
    });

    it('marks the tokens as estimated when the provider reports none', async () => {
      await boot({}, { realRuntime: true });
      generate.mockResolvedValue({ text: 'fine' });
      await run('hi').expect(200);
      const history = (await as(a).get(`/agents/${agentId}/runs`).expect(200))
        .body as Record<string, unknown>[];
      expect(history[0]?.tokensEstimated).toBe(true);
      expect(history[0]?.inputTokens).toBeGreaterThan(0);
    });

    it('stops a looping run at the token budget: exhausted, 502, no further call', async () => {
      await boot(
        {},
        {
          realRuntime: true,
          agent: { executionMode: 'loop', tools: ['get_temperature'] },
        },
      );
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(
            new Response(JSON.stringify({ current: { temperature_2m: 1 } })),
          ),
      );
      generate.mockResolvedValue(toolCall(usage(20_000, 2_000)));
      await run('hi').expect(502);
      // 22,000 per call: the third call would start at 44,000 < 50,000, the fourth never does.
      expect(generate).toHaveBeenCalledTimes(3);
      const history = (await as(a).get(`/agents/${agentId}/runs`).expect(200))
        .body as Record<string, unknown>[];
      expect(history[0]).toMatchObject({
        status: 'failed',
        state: 'exhausted',
        error: 'token budget reached',
      });
    });
  });

  describe('hard time limit (CA6, CA9)', () => {
    it('interrupts a model call that never answers: exhausted, 502, within the limit plus tolerance', async () => {
      await boot({ AGENT_LOOP_MAX_DURATION_MS: '60' }, { realRuntime: true });
      let aborted = false;
      generate.mockImplementation(
        (_input: unknown, options: { abortSignal: AbortSignal }) => {
          options.abortSignal.addEventListener('abort', () => (aborted = true));
          return hangForever();
        },
      );
      const started = Date.now();
      await run('hi').expect(502);
      expect(Date.now() - started).toBeLessThan(60 + TIME_LIMIT_TOLERANCE_MS);
      expect(aborted).toBe(true);
      const history = (await as(a).get(`/agents/${agentId}/runs`).expect(200))
        .body as Record<string, unknown>[];
      expect(history[0]).toMatchObject({
        state: 'exhausted',
        error: 'time limit reached',
      });
    });

    it('interrupts a tool that never answers', async () => {
      await boot(
        { AGENT_LOOP_MAX_DURATION_MS: '60' },
        {
          realRuntime: true,
          agent: { executionMode: 'loop', tools: ['get_temperature'] },
        },
      );
      vi.stubGlobal(
        'fetch',
        vi.fn(() => hangForever()),
      );
      generate.mockResolvedValue(toolCall());
      const started = Date.now();
      await run('hi').expect(502);
      expect(Date.now() - started).toBeLessThan(60 + TIME_LIMIT_TOLERANCE_MS);
      const history = (await as(a).get(`/agents/${agentId}/runs`).expect(200))
        .body as Record<string, unknown>[];
      expect(history[0]).toMatchObject({
        state: 'exhausted',
        error: 'time limit reached',
      });
    });

    it('is 120 s by default, in every mode, without waiting for real time', async () => {
      await boot({}, { realRuntime: true });
      const runtime = env.get(AgentRuntimeService);
      const agent = env.agents.agents.get(agentId) as AgentRecord;
      generate.mockReturnValue(hangForever());
      vi.useFakeTimers();
      const started = Date.now();
      const result = runtime.run(agent, 'hi').catch((error: unknown) => error);
      await vi.advanceTimersByTimeAsync(DEFAULT_RUN_LIMITS.maxDurationMs);
      expect(await result).toMatchObject({ message: 'time limit reached' });
      expect(Date.now() - started).toBeLessThanOrEqual(
        DEFAULT_RUN_LIMITS.maxDurationMs + TIME_LIMIT_TOLERANCE_MS,
      );
    });
  });

  describe('configuration cannot disable a limit (CA8)', () => {
    it('falls back to the safe default for missing, invalid, zero or negative values', () => {
      const names = [
        'RUN_MAX_INPUT_CHARS',
        'RUN_MAX_TOTAL_INPUT_CHARS',
        'RUN_MAX_OUTPUT_TOKENS',
        'RUN_TOKEN_BUDGET',
        'AGENT_LOOP_MAX_DURATION_MS',
        'RUN_MAX_CONCURRENT',
        'RUN_MAX_PER_MINUTE',
        'WEBHOOK_MAX_PER_MINUTE',
      ];
      for (const bad of [undefined, '', 'abc', '0', '-1', '-9999', '2.5']) {
        const config = Object.fromEntries(
          names.map((name) => [name, bad]),
        ) as NodeJS.ProcessEnv;
        expect(readRunLimits(config)).toEqual(DEFAULT_RUN_LIMITS);
      }
    });

    it('enforces the default size limit when the variable is invalid', async () => {
      await boot({ RUN_MAX_INPUT_CHARS: '0' });
      await run('x'.repeat(20_001)).expect(400);
      await run('x'.repeat(20_000)).expect(200);
    });

    it('enforces the default token budget when the variable is negative', async () => {
      await boot(
        { RUN_TOKEN_BUDGET: '-1' },
        {
          realRuntime: true,
          agent: { executionMode: 'loop', tools: ['get_temperature'] },
        },
      );
      vi.stubGlobal(
        'fetch',
        vi
          .fn()
          .mockResolvedValue(
            new Response(JSON.stringify({ current: { temperature_2m: 1 } })),
          ),
      );
      generate.mockResolvedValue(toolCall(usage(30_000, 0)));
      await run('hi').expect(502);
      expect(generate).toHaveBeenCalledTimes(2);
    });

    it('offers no way to change a limit per agent', async () => {
      await boot();
      for (const field of [
        'tokenBudget',
        'maxTokens',
        'maxDurationMs',
        'timeoutMs',
        'rateLimit',
      ]) {
        await as(a)
          .post('/agents')
          .send({
            name: `Other ${field}`,
            instructions: 'x',
            [field]: 999_999_999,
          })
          .expect(400);
      }
    });
  });
});
