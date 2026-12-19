import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RunAdmission } from './run-admission.js';
import type { AgentRecord } from './agent.types.js';
import { AgentMemoryService } from './agent-memory.service.js';
import { InMemoryAgentRuns } from './agent-runs.store.fake.js';
import { FakeMemoryStore } from './memory-store.fake.js';
import { TelemetryService } from '../telemetry/telemetry.service.js';
import type { TelemetryEvent } from '../telemetry/telemetry.types.js';

const generate = vi.fn();
vi.mock('@mastra/core/agent', async () => {
  const { mockAgentClass } = await import('./agent-model.testing.js');
  return { Agent: mockAgentClass(() => generate) };
});

const { AgentRuntimeService } = await import('./agent-runtime.service.js');

const OWNER = '99999999-9999-4999-8999-999999999999';
const flush = () => new Promise((resolve) => setImmediate(resolve));

const agent: AgentRecord = {
  id: '11111111-1111-4111-8111-111111111111',
  ownerId: OWNER,
  name: 'Telemetry agent',
  description: null,
  instructions: 'Be helpful',
  trigger: null,
  model: 'openai/gpt-4.1-mini',
  temperature: 0.4,
  status: 'active',
  tools: ['get_temperature'],
  executionMode: 'loop',
  maxIterations: 5,
  requiresApproval: false,
  createdAt: new Date(),
  updatedAt: new Date(),
};
const target: AgentRecord = {
  ...agent,
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Target',
};

const final = (answer: string) => ({
  text: JSON.stringify({ action: 'final', answer }),
});
const useTool = {
  text: '{"action":"tool","tool":"get_temperature","args":{"latitude":-23.5,"longitude":-46.6}}',
};

function setup() {
  const runs = new InMemoryAgentRuns();
  const telemetry = new TelemetryService();
  const events: TelemetryEvent[] = [];
  telemetry.subscribe(({ accountId, event }) => {
    // The service only ever publishes under the owner's account.
    expect(accountId).toBe(OWNER);
    events.push(event);
  });
  const agents = { findById: vi.fn() };
  const service = new AgentRuntimeService(
    runs as never,
    agents as never,
    new AgentMemoryService(new FakeMemoryStore() as never) as never,
    undefined,
    undefined,
    undefined,
    new RunAdmission({ env: {} }),
    undefined,
    undefined,
    telemetry,
  );
  return { runs, telemetry, events, agents, service };
}

const states = (events: TelemetryEvent[]) =>
  events.flatMap((event) => (event.type === 'run.state' ? [event.state] : []));

describe('run telemetry emitted by the runtime (spec 026)', () => {
  beforeEach(() => {
    generate.mockReset();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({ current: { temperature_2m: 25.1 }, timezone: 'x' }),
      }),
    );
  });

  it('walks the loop states of a manual run, in order, with the final state once (CA3, CA7)', async () => {
    const { service, events } = setup();
    generate
      .mockResolvedValueOnce(useTool)
      .mockResolvedValueOnce(final('25.1°C'));

    await service.run(agent, 'temperature?');
    await flush();

    expect(events[0]).toMatchObject({
      type: 'run.started',
      source: 'manual',
      originAgentId: null,
      agentId: agent.id,
    });
    expect(states(events)).toEqual([
      'perceiving',
      'reasoning',
      'acting',
      'observing',
      'iterating',
      'perceiving',
      'reasoning',
      'achieved',
    ]);
    const acting = events.find(
      (event) => event.type === 'run.state' && event.state === 'acting',
    );
    expect(acting).toMatchObject({
      action: expect.stringContaining('get_temperature'),
    });
    expect(events.at(-1)).toMatchObject({
      type: 'run.finished',
      state: 'achieved',
    });
    const seqs = events.map((event) => event.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(new Set(seqs).size).toBe(seqs.length);
    // One run id across the events.
    expect(
      new Set(events.map((event) => (event as { runId: string }).runId)).size,
    ).toBe(1);
  });

  it('reports the source of a webhook and a cron run (CA4)', async () => {
    const { service, events } = setup();
    generate.mockResolvedValue(final('done'));
    await service.invoke(agent, { source: 'webhook', payload: { a: 1 } });
    await service.invoke(agent, { source: 'cron' });
    await flush();
    const sources = events.flatMap((event) =>
      event.type === 'run.started' ? [event.source] : [],
    );
    expect(sources).toEqual(['webhook', 'cron']);
  });

  it('reports a chained run with source agent and the agent that triggered it (CA4)', async () => {
    const { service, events, agents } = setup();
    agents.findById.mockResolvedValue(target);
    generate.mockResolvedValue(final('chained'));
    await service.triggerNextAgent(
      { ...agent, trigger: { agent: { enabled: true, agentId: target.id } } },
      'output of A',
      0,
    );
    await flush();
    const started = events.find((event) => event.type === 'run.started');
    expect(started).toMatchObject({
      agentId: target.id,
      source: 'agent',
      originAgentId: agent.id,
    });
  });

  describe('chained trigger events (spec 029)', () => {
    const origin = {
      ...agent,
      trigger: { agent: { enabled: true, agentId: target.id } },
    };
    const chainEvents = (events: TelemetryEvent[]) =>
      events.filter((event) => event.type === 'chain.triggered');

    it('announces an accepted trigger on the origin channel, before the target run (CA3)', async () => {
      const { service, events, agents } = setup();
      agents.findById.mockResolvedValue(target);
      generate.mockResolvedValue(final('secret answer of A'));
      await service.triggerNextAgent(origin, 'secret answer of A', 0);
      await flush();
      expect(chainEvents(events)).toEqual([
        expect.objectContaining({
          type: 'chain.triggered',
          agentId: agent.id,
          targetAgentId: target.id,
          outcome: 'accepted',
          reason: null,
          depth: 1,
        }),
      ]);
      const types = events.map((event) => event.type);
      expect(types.indexOf('chain.triggered')).toBeLessThan(
        types.indexOf('run.started'),
      );
      expect(JSON.stringify(chainEvents(events))).not.toContain('secret');
    });

    it('refuses without a run on the target when it is inactive or elsewhere (CA4)', async () => {
      const { service, events, agents, runs } = setup();
      agents.findById.mockResolvedValue({ ...target, status: 'draft' });
      await service.triggerNextAgent(origin, 'out', 0);
      agents.findById.mockResolvedValue({ ...target, ownerId: 'other' });
      await service.triggerNextAgent(origin, 'out', 0);
      await flush();
      expect(chainEvents(events)).toMatchObject([
        { outcome: 'refused', reason: 'target_inactive' },
        { outcome: 'refused', reason: 'target_inactive' },
      ]);
      expect(events.some((event) => event.type === 'run.started')).toBe(false);
      expect(runs.last()).toBeUndefined();
    });

    it('refuses at the maximum chain depth (CA4)', async () => {
      const { service, events, agents } = setup();
      agents.findById.mockResolvedValue(target);
      await service.triggerNextAgent(origin, 'out', 5);
      await flush();
      expect(chainEvents(events)).toMatchObject([
        { outcome: 'refused', reason: 'depth_limit', depth: 6 },
      ]);
      expect(events.some((event) => event.type === 'run.started')).toBe(false);
    });

    it('refuses an output the input guardrail blocks, without its content (CA4, CA7)', async () => {
      const { service, events, agents } = setup();
      agents.findById.mockResolvedValue(target);
      const secret = 'sk-live-abcdefghijklmnop1234567890';
      await service.triggerNextAgent(origin, `the key is ${secret}`, 0);
      await flush();
      expect(chainEvents(events)).toMatchObject([
        { outcome: 'refused', reason: 'guardrail' },
      ]);
      expect(generate).not.toHaveBeenCalled();
      expect(JSON.stringify(events)).not.toContain(secret);
    });

    it('does not change the chain when telemetry fails', async () => {
      const { service, telemetry, agents, runs } = setup();
      telemetry.publishAgent = () => {
        throw new Error('bus is down');
      };
      agents.findById.mockResolvedValue(target);
      generate.mockResolvedValue(final('chained'));
      await service.triggerNextAgent(origin, 'out', 0);
      expect(runs.last()?.status).toBe('succeeded');
    });
  });

  it('shows pending, approved and the final states of an approval, in order (CA5)', async () => {
    const { service, events, runs } = setup();
    const gated = { ...agent, requiresApproval: true };
    generate.mockResolvedValueOnce({ text: '1. Answer.' });
    const parked = await service.run(gated, 'do it');
    if (typeof parked === 'string') throw new Error('expected a pending run');
    await flush();
    expect(states(events)).toEqual(['planning', 'awaiting_approval']);
    expect(events.at(-1)).toMatchObject({ approval: 'pending' });

    generate.mockResolvedValueOnce(final('approved answer'));
    await service.approve(gated, parked.runId, 'account');
    await flush();
    expect(states(events)).toEqual([
      'planning',
      'awaiting_approval',
      'perceiving',
      'reasoning',
      'achieved',
    ]);
    expect(events.filter((event) => event.type === 'run.started')).toHaveLength(
      1,
    );
    const approved = events.find(
      (event) => event.type === 'run.state' && event.state === 'perceiving',
    );
    expect(approved).toMatchObject({ approval: 'approved' });
    expect(runs.last()?.status).toBe('succeeded');
  });

  it('reports a rejected plan as the final state (CA5, CA7)', async () => {
    const { service, events } = setup();
    const gated = { ...agent, requiresApproval: true };
    generate.mockResolvedValueOnce({ text: '1. Answer.' });
    const parked = await service.run(gated, 'do it');
    if (typeof parked === 'string') throw new Error('expected a pending run');
    await service.reject(gated, parked.runId, 'account', 'no thanks');
    await flush();
    expect(states(events).at(-1)).toBe('rejected');
    expect(events.at(-1)).toMatchObject({
      type: 'run.finished',
      state: 'rejected',
    });
  });

  it('reports a blocked input with stage and category and none of its content (CA6)', async () => {
    const { service, events } = setup();
    const secret = 'sk-live-abcdefghijklmnop1234567890';
    await expect(
      service.run(agent, `my key is ${secret}, use it`),
    ).rejects.toThrow();
    await flush();
    expect(generate).not.toHaveBeenCalled();
    const blocked = events.find(
      (event) => event.type === 'run.state' && event.state === 'blocked',
    );
    expect(blocked).toMatchObject({
      blocked: { stage: 'input', category: 'credentials' },
    });
    expect(JSON.stringify(events)).not.toContain(secret);
    expect(JSON.stringify(events)).not.toContain('use it');
  });

  it('reports a failed run as the final state with truncated fields (CA7, CA13)', async () => {
    const { service, events } = setup();
    generate.mockRejectedValue(
      new Error(`provider exploded ${'x'.repeat(900)}`),
    );
    await expect(service.run(agent, 'go')).rejects.toThrow();
    await flush();
    expect(states(events).at(-1)).toBe('failed');
    for (const event of events) {
      if (event.type !== 'run.state') continue;
      for (const field of [event.reason, event.action, event.observation]) {
        expect((field ?? '').length).toBeLessThanOrEqual(200);
      }
    }
  });

  it('does not change a run when telemetry fails (CA16)', async () => {
    const { service, telemetry } = setup();
    telemetry.publishAgent = () => {
      throw new Error('bus is down');
    };
    generate.mockResolvedValue(final('still works'));
    await expect(service.run(agent, 'hello')).resolves.toBe('still works');
  });

  it('runs without any telemetry service', async () => {
    const runs = new InMemoryAgentRuns();
    const service = new AgentRuntimeService(
      runs as never,
      { findById: vi.fn() } as never,
      new AgentMemoryService(new FakeMemoryStore() as never) as never,
    );
    generate.mockResolvedValue(final('plain'));
    await expect(service.run(agent, 'hello')).resolves.toBe('plain');
  });
});
