import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentRecord } from './agent.types.js';
import type { PendingRun } from './agent-runs.repository.js';
import { AgentMemoryService } from './agent-memory.service.js';
import { FakeMemoryStore } from './memory-store.fake.js';

const generate = vi.fn();
vi.mock('@mastra/core/agent', async () => {
  const { mockAgentClass } = await import('./agent-model.testing.js');
  return { Agent: mockAgentClass(() => generate) };
});

const { AgentRuntimeService, isPendingApproval, buildPlanningPrompt } =
  await import('./agent-runtime.service.js');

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
  tools: ['get_temperature'],
  executionMode: 'loop',
  maxIterations: 5,
  requiresApproval: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const final = (answer: string) => ({
  text: JSON.stringify({ action: 'final', answer }),
});

const pendingRun = (overrides: Partial<PendingRun> = {}): PendingRun => ({
  id: 'run-1',
  agentId: agent.id,
  source: 'manual',
  status: 'awaiting_approval',
  input: 'do it',
  plan: '1. Answer.',
  transitions: [
    {
      from: null,
      to: 'planning',
      reason: 'run started; approval required',
      at: '2026-12-14T00:00:00.000Z',
      iteration: null,
    },
    {
      from: 'planning',
      to: 'awaiting_approval',
      reason: 'plan ready; waiting for human approval',
      at: '2026-12-14T00:00:01.000Z',
      iteration: null,
    },
  ],
  conversation: [],
  conversationId: null,
  originAgentId: null,
  originDepth: null,
  usage: null,
  ...overrides,
});

describe('AgentRuntimeService approval (spec 015)', () => {
  let repository: Record<string, ReturnType<typeof vi.fn>>;
  let service: InstanceType<typeof AgentRuntimeService>;

  beforeEach(() => {
    generate.mockReset();
    repository = {
      start: vi.fn().mockResolvedValue('run-1'),
      progress: vi.fn().mockResolvedValue(undefined),
      finish: vi.fn().mockResolvedValue(undefined),
      awaitApproval: vi.fn().mockResolvedValue(undefined),
      findPending: vi.fn().mockResolvedValue(pendingRun()),
      claimApproval: vi.fn().mockResolvedValue(true),
      reject: vi.fn().mockResolvedValue(true),
    };
    service = new AgentRuntimeService(
      repository as never,
      { findById: vi.fn() } as never,
      new AgentMemoryService(new FakeMemoryStore() as never) as never,
    );
  });

  it('only plans: one model call, no tool, run parked as awaiting approval (CA4)', async () => {
    generate.mockResolvedValue({ text: '1. Call get_temperature for SP.' });

    const result = await service.run(agent, 'temperature in SP?');

    expect(result).toEqual({
      pending: true,
      runId: 'run-1',
      plan: '1. Call get_temperature for SP.',
    });
    expect(isPendingApproval(result)).toBe(true);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0]?.[0]).toContain('Do NOT execute anything');
    expect(generate.mock.calls[0]?.[0]).toContain('get_temperature');
    expect(repository.start).toHaveBeenCalledWith(
      expect.objectContaining({
        input: 'temperature in SP?',
        conversation: [],
      }),
    );
    const parked = repository.awaitApproval.mock.calls[0]?.[1] as {
      plan: string;
      transitions: Array<{ to: string }>;
    };
    expect(parked.transitions.map((item) => item.to)).toEqual([
      'planning',
      'awaiting_approval',
    ]);
    expect(repository.finish).not.toHaveBeenCalled();
  });

  it('masks secrets in the stored plan (CA19)', async () => {
    generate.mockResolvedValue({ text: 'Use key sk-abc123XYZabc123 now' });

    await service.run(agent, 'x');

    const parked = repository.awaitApproval.mock.calls[0]?.[1] as {
      plan: string;
    };
    expect(parked.plan).not.toContain('sk-abc123XYZabc123');
  });

  it('fails the run, without a pending state, when the plan fails (CA11)', async () => {
    generate.mockRejectedValue(new Error('Incorrect API key sk-abc123XYZ'));

    await expect(service.run(agent, 'x')).rejects.toThrow();

    expect(repository.awaitApproval).not.toHaveBeenCalled();
    const saved = repository.finish.mock.calls[0]?.[1] as {
      status: string;
      error: string;
    };
    expect(saved.status).toBe('failed');
    expect(saved.error).not.toContain('sk-abc123XYZ');
  });

  it('fails when the model returns an empty plan', async () => {
    generate.mockResolvedValue({ text: '   ' });

    await expect(service.run(agent, 'x')).rejects.toThrow(/empty plan/);
    expect(repository.awaitApproval).not.toHaveBeenCalled();
  });

  it('keeps the history of a conversation to run after approval (CA6)', async () => {
    generate.mockResolvedValue({ text: 'plan' });
    const conversation = [{ role: 'user' as const, content: 'hi' }];

    await service.run(agent, 'next', conversation, undefined);

    expect(repository.start).toHaveBeenCalledWith(
      expect.objectContaining({ conversation }),
    );
  });

  it('approve executes the same run with the plan and continues the timeline (CA6)', async () => {
    generate.mockResolvedValue(final('done'));

    await expect(service.approve(agent, 'run-1', OWNER)).resolves.toBe('done');

    expect(repository.start).not.toHaveBeenCalled();
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate.mock.calls[0]?.[0]).toContain('OBJECTIVE:\ndo it');
    expect(generate.mock.calls[0]?.[0]).toContain('APPROVED PLAN');
    expect(generate.mock.calls[0]?.[0]).toContain('1. Answer.');
    const saved = repository.finish.mock.calls[0]?.[1] as {
      status: string;
      transitions: Array<{ from: string | null; to: string; reason: string }>;
    };
    expect(saved.status).toBe('succeeded');
    expect(saved.transitions.map((item) => item.to)).toEqual([
      'planning',
      'awaiting_approval',
      'perceiving',
      'reasoning',
      'achieved',
    ]);
    expect(saved.transitions[2]).toMatchObject({
      from: 'awaiting_approval',
      reason: 'plan approved by a human',
    });
  });

  it('records who approved the run when claiming it (spec 016, CA10)', async () => {
    generate.mockResolvedValue(final('ok'));
    const decider = '77777777-7777-4777-8777-777777777777';

    await service.approve(agent, 'run-1', decider);

    expect(repository.claimApproval).toHaveBeenCalledWith('run-1', decider);
  });

  it('approve in single shot appends the plan to the answer request', async () => {
    generate.mockResolvedValue({ text: 'answer' });
    const single = {
      ...agent,
      executionMode: 'single_shot' as const,
      tools: [],
    };

    await expect(service.approve(single, 'run-1', OWNER)).resolves.toBe(
      'answer',
    );

    expect(generate.mock.calls[0]?.[0]).toContain('do it');
    expect(generate.mock.calls[0]?.[0]).toContain('APPROVED PLAN');
  });

  it('approve does not plan again even if the toggle is still on', async () => {
    generate.mockResolvedValue(final('ok'));

    await service.approve(agent, 'run-1', OWNER);

    expect(repository.awaitApproval).not.toHaveBeenCalled();
  });

  it('approve keeps the original origin and conversation', async () => {
    repository.findPending.mockResolvedValue(
      pendingRun({
        source: 'agent',
        originAgentId: '22222222-2222-4222-8222-222222222222',
        originDepth: 2,
        conversation: [{ role: 'user', content: 'hi' }],
      }),
    );
    generate.mockResolvedValue(final('ok'));
    const next = vi
      .spyOn(service, 'triggerNextAgent')
      .mockResolvedValue(undefined);

    await service.approve(
      { ...agent, trigger: { agent: { enabled: true, agentId: 'b' } } },
      'run-1',
      OWNER,
    );

    expect(generate.mock.calls[0]?.[0]).toContain('User: hi');
    // Chain continues only after the approved run succeeded, at the stored depth.
    expect(next).toHaveBeenCalledWith(expect.anything(), 'ok', 2);
  });

  it('approve is refused (409) when the run is not awaiting approval (CA8)', async () => {
    repository.findPending.mockResolvedValue(
      pendingRun({ status: 'succeeded' }),
    );

    await expect(service.approve(agent, 'run-1', OWNER)).rejects.toMatchObject({
      status: 409,
    });
    expect(generate).not.toHaveBeenCalled();
  });

  it('approve is 404 for a missing run or one of another agent (CA8)', async () => {
    repository.findPending.mockResolvedValueOnce(null);
    await expect(service.approve(agent, 'run-1', OWNER)).rejects.toMatchObject({
      status: 404,
    });
    repository.findPending.mockResolvedValueOnce(
      pendingRun({ agentId: 'other' }),
    );
    await expect(service.approve(agent, 'run-1', OWNER)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('two approvals run once: the loser of the claim gets 409 (CA8)', async () => {
    repository.claimApproval.mockResolvedValue(false);

    await expect(service.approve(agent, 'run-1', OWNER)).rejects.toMatchObject({
      status: 409,
    });
    expect(generate).not.toHaveBeenCalled();
  });

  it('approve of a draft agent is refused without claiming the run (CA12)', async () => {
    await expect(
      service.approve({ ...agent, status: 'draft' }, 'run-1', OWNER),
    ).rejects.toMatchObject({ status: 409 });
    expect(repository.claimApproval).not.toHaveBeenCalled();
  });

  it('approve still applies when the toggle was turned off meanwhile (CA12)', async () => {
    generate.mockResolvedValue(final('ok'));

    await expect(
      service.approve({ ...agent, requiresApproval: false }, 'run-1', OWNER),
    ).resolves.toBe('ok');
  });

  it('reject executes nothing and records the reason (CA7)', async () => {
    await service.reject(agent, 'run-1', OWNER, 'too risky');

    expect(generate).not.toHaveBeenCalled();
    expect(repository.reject).toHaveBeenCalledWith(
      'run-1',
      'too risky',
      expect.objectContaining({ from: 'awaiting_approval', to: 'rejected' }),
      OWNER,
    );
  });

  it('reject works for a draft agent and without reason (CA12c)', async () => {
    await service.reject({ ...agent, status: 'draft' }, 'run-1', OWNER);

    expect(repository.reject).toHaveBeenCalledWith(
      'run-1',
      null,
      expect.objectContaining({ to: 'rejected' }),
      OWNER,
    );
  });

  it('reject is 409 when already decided (CA8)', async () => {
    repository.reject.mockResolvedValue(false);

    await expect(service.reject(agent, 'run-1', OWNER)).rejects.toMatchObject({
      status: 409,
    });
  });

  it('a pending run never triggers the agent chain (CA10)', async () => {
    generate.mockResolvedValue({ text: 'plan' });
    const next = vi
      .spyOn(service, 'triggerNextAgent')
      .mockResolvedValue(undefined);

    await service.run(
      { ...agent, trigger: { agent: { enabled: true, agentId: 'b' } } },
      'x',
    );

    expect(next).not.toHaveBeenCalled();
  });

  it('webhook and cron invocations also wait for approval (CA9)', async () => {
    generate.mockResolvedValue({ text: 'plan' });

    await service.invoke(agent, { source: 'webhook', payload: { a: 1 } });

    expect(repository.awaitApproval).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(repository.start).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'webhook' }),
    );
  });

  it('builds a planning prompt without tools for single shot', () => {
    expect(buildPlanningPrompt('hello', [])).toContain('TOOLS: none');
  });
});
