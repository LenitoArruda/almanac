import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentRecord } from './agent.types.js';

const generate = vi.fn();
vi.mock('@mastra/core/agent', () => ({
  Agent: class {
    generate = generate;
  },
}));

const {
  AgentRuntimeService,
  sanitizeRunError,
  parseDecision,
  clipStoredValue,
} = await import('./agent-runtime.service.js');

const agent: AgentRecord = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'A',
  description: null,
  instructions: 'i',
  trigger: {
    cron: {
      enabled: true,
      expression: '* * * * *',
      prompt: 'Qual a temperatura de SP?',
    },
  },
  model: 'openai/gpt-4.1-mini',
  temperature: 0.4,
  status: 'active',
  tools: [],
  createdAt: new Date(),
  updatedAt: new Date(),
};

const final = (answer: string) => ({
  text: JSON.stringify({ action: 'final', answer }),
});

describe('AgentRuntimeService run history', () => {
  let repository: {
    start: ReturnType<typeof vi.fn>;
    progress: ReturnType<typeof vi.fn>;
    finish: ReturnType<typeof vi.fn>;
  };
  let service: InstanceType<typeof AgentRuntimeService>;

  beforeEach(() => {
    generate.mockReset();
    repository = {
      start: vi.fn().mockResolvedValue('run-1'),
      progress: vi.fn().mockResolvedValue(undefined),
      finish: vi.fn().mockResolvedValue(undefined),
    };
    service = new AgentRuntimeService(repository as never);
  });

  it('records a successful manual run with temperature applied', async () => {
    generate.mockResolvedValue(final('SELECT 1;'));

    await expect(service.run(agent, 'give sql')).resolves.toBe('SELECT 1;');

    expect(generate).toHaveBeenCalledWith(
      expect.stringContaining('OBJECTIVE:\ngive sql'),
      { modelSettings: { temperature: 0.4 } },
    );
    expect(repository.start).toHaveBeenCalledWith({
      agentId: agent.id,
      source: 'manual',
      input: 'give sql',
    });
    expect(repository.finish).toHaveBeenCalledWith(
      'run-1',
      expect.objectContaining({
        status: 'succeeded',
        state: 'achieved',
        iterations: 1,
        output: 'SELECT 1;',
      }),
    );
  });

  it('records a failed run with a sanitized error and rethrows', async () => {
    generate.mockRejectedValue(new Error('Incorrect API key sk-abc123XYZ'));

    await expect(service.run(agent, 'x')).rejects.toThrow();

    const saved = repository.finish.mock.calls[0]?.[1] as {
      status: string;
      state: string;
      error: string;
    };
    expect(saved.status).toBe('failed');
    expect(saved.state).toBe('failed');
    expect(saved.error).not.toContain('abc123XYZ');
    expect(saved.error).toContain('sk-***');
  });

  it('records exhausted runs as failed and throws (CA8/CA12b)', async () => {
    vi.stubEnv('AGENT_LOOP_MAX_ITERATIONS', '2');
    generate.mockResolvedValue({ text: 'not json' });

    await expect(service.run(agent, 'x')).rejects.toThrow(
      'iteration limit reached',
    );

    expect(generate).toHaveBeenCalledTimes(2);
    expect(repository.finish).toHaveBeenCalledWith(
      'run-1',
      expect.objectContaining({
        status: 'failed',
        state: 'exhausted',
        error: 'iteration limit reached',
      }),
    );
    vi.unstubAllEnvs();
  });

  it('uses the schedule prompt for cron runs and the payload for webhooks', async () => {
    generate.mockResolvedValue(final('ok'));

    await service.invoke(agent, { source: 'cron' });
    await service.invoke(agent, { source: 'webhook', payload: { a: 1 } });

    expect(repository.start).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        source: 'cron',
        input: 'Qual a temperatura de SP?',
      }),
    );
    expect(repository.start).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        source: 'webhook',
        input: 'Webhook trigger payload:\n{"a":1}',
      }),
    );
  });

  it('does not fail the run when recording the history fails', async () => {
    generate.mockResolvedValue(final('fine'));
    repository.start.mockRejectedValue(new Error('db down'));

    await expect(service.run(agent, 'x')).resolves.toBe('fine');

    repository.start.mockResolvedValue('run-2');
    repository.progress.mockRejectedValue(new Error('db down'));
    repository.finish.mockRejectedValue(new Error('db down'));
    await expect(service.run(agent, 'x')).resolves.toBe('fine');
  });

  it('runs an enabled tool in the platform loop and feeds the observation back', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          current: { time: '2026-12-10T10:00', temperature_2m: 25.1 },
          current_units: { temperature_2m: '°C' },
        }),
      }),
    );
    generate
      .mockResolvedValueOnce({
        text: '```json\n{"action":"tool","tool":"get_temperature","args":{"latitude":-23.5,"longitude":-46.6}}\n```',
      })
      .mockResolvedValueOnce(final('25.1°C'));

    const output = await service.run(
      { ...agent, tools: ['get_temperature'] },
      'temp?',
    );

    expect(output).toBe('25.1°C');
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate.mock.calls[1]?.[0]).toContain('called get_temperature');
    expect(generate.mock.calls[1]?.[0]).toContain('25.1');
    const finished = repository.finish.mock.calls[0]?.[1] as {
      iterations: number;
      transitions: { to: string }[];
    };
    expect(finished.iterations).toBe(2);
    expect(finished.transitions.map((t) => t.to)).toContain('observing');
    vi.unstubAllGlobals();
  });

  it('truncates and masks secrets in stored values', () => {
    expect(sanitizeRunError(new Error('Bearer abc.def sk-live_123'))).toBe(
      'Bearer *** sk-***',
    );
    expect(sanitizeRunError('x'.repeat(900))).toHaveLength(500);
    expect(clipStoredValue('y'.repeat(5000))).toHaveLength(2000);
    expect(clipStoredValue({ k: 'sk-secret1' })).toBe('{"k":"sk-***"}');
  });
});

describe('parseDecision', () => {
  it('parses final answers and fenced JSON', () => {
    expect(parseDecision('{"action":"final","answer":"hi"}', [])).toEqual({
      kind: 'final',
      answer: 'hi',
    });
  });

  it('accepts only enabled tools with valid arguments', () => {
    const call = (tool: string, args: unknown) =>
      parseDecision(JSON.stringify({ action: 'tool', tool, args }), [
        'get_temperature',
      ]);

    expect(call('get_temperature', { latitude: 1, longitude: 2 })).toEqual({
      kind: 'tool',
      tool: 'get_temperature',
      args: { latitude: 1, longitude: 2 },
    });
    expect(call('other', {}).kind).toBe('invalid');
    expect(call('get_temperature', { latitude: 999, longitude: 2 }).kind).toBe(
      'invalid',
    );
  });

  it('flags non-JSON and malformed replies as invalid', () => {
    expect(parseDecision('sure!', []).kind).toBe('invalid');
    expect(parseDecision('{bad json}', []).kind).toBe('invalid');
    expect(parseDecision('{"action":"dance"}', []).kind).toBe('invalid');
  });
});
