import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentRecord } from './agent.types.js';

const generate = vi.fn();
vi.mock('@mastra/core/agent', () => ({
  Agent: class {
    generate = generate;
  },
}));

const { AgentRuntimeService, sanitizeRunError } =
  await import('./agent-runtime.service.js');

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

describe('AgentRuntimeService run history', () => {
  let repository: { create: ReturnType<typeof vi.fn> };
  let service: InstanceType<typeof AgentRuntimeService>;

  beforeEach(() => {
    generate.mockReset();
    repository = { create: vi.fn().mockResolvedValue(undefined) };
    service = new AgentRuntimeService(repository as never);
  });

  it('records a successful manual run with temperature applied', async () => {
    generate.mockResolvedValue({ text: 'SELECT 1;' });

    await expect(service.run(agent, 'give sql')).resolves.toBe('SELECT 1;');

    expect(generate).toHaveBeenCalledWith('give sql', {
      modelSettings: { temperature: 0.4 },
    });
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: agent.id,
        source: 'manual',
        status: 'succeeded',
        input: 'give sql',
        output: 'SELECT 1;',
      }),
    );
  });

  it('records a failed run with a sanitized error and rethrows', async () => {
    generate.mockRejectedValue(new Error('Incorrect API key sk-abc123XYZ'));

    await expect(service.run(agent, 'x')).rejects.toThrow();

    const saved = repository.create.mock.calls[0]?.[0] as {
      status: string;
      error: string;
    };
    expect(saved.status).toBe('failed');
    expect(saved.error).not.toContain('abc123XYZ');
    expect(saved.error).toContain('sk-***');
  });

  it('uses the schedule prompt for cron runs and the payload for webhooks', async () => {
    generate.mockResolvedValue({ text: 'ok' });

    await service.invoke(agent, { source: 'cron' });
    await service.invoke(agent, { source: 'webhook', payload: { a: 1 } });

    expect(repository.create).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        source: 'cron',
        input: 'Qual a temperatura de SP?',
      }),
    );
    expect(repository.create).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        source: 'webhook',
        input: 'Webhook trigger payload:\n{"a":1}',
      }),
    );
  });

  it('does not fail the run when recording the history fails', async () => {
    generate.mockResolvedValue({ text: 'fine' });
    repository.create.mockRejectedValue(new Error('db down'));

    await expect(service.run(agent, 'x')).resolves.toBe('fine');
  });

  it('truncates and masks secrets in stored errors', () => {
    expect(sanitizeRunError(new Error('Bearer abc.def sk-live_123'))).toBe(
      'Bearer *** sk-***',
    );
    expect(sanitizeRunError('x'.repeat(900))).toHaveLength(500);
  });
});
