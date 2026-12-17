import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootFlow, finish, say, type Flow } from './flow-helpers.js';
import { signUpAndLogin } from './harness.js';
import type {
  LiveSnapshot,
  PublishedTelemetry,
  TelemetryEvent,
} from '../src/modules/telemetry/telemetry.types.js';

// Spec 026: live telemetry. A run, whatever started it, and the creation or
// removal of an agent are published on the bus the WebSocket reads, under the
// account that owns them, and the snapshot route gives the state to start from.
const generate = vi.fn();
vi.mock('@mastra/core/agent', async () => {
  const { mockAgentClass } =
    await import('../src/modules/agents/agent-model.testing.js');
  return { Agent: mockAgentClass(() => generate) };
});

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('live telemetry', () => {
  let flow: Flow;
  let published: PublishedTelemetry[];

  beforeEach(async () => {
    generate.mockReset();
    flow = await bootFlow();
    published = [];
    flow.env.telemetry.subscribe((item) => published.push(item));
  });
  afterEach(() => flow.close());

  const typesOf = (agentId: string): TelemetryEvent[] =>
    published
      .filter((item) => item.event.agentId === agentId)
      .map((item) => item.event);
  const snapshot = async () =>
    (await flow.api.get('/telemetry/agents').expect(200)).body as LiveSnapshot;

  it('[flow:telemetry] publishes a manual run under its account and keeps the final state in the snapshot', async () => {
    const agentId = await flow.createAgent();
    generate.mockResolvedValueOnce(finish('hello'));
    await flow.api
      .post(`/agents/${agentId}/run`)
      .send({ input: 'Say hello' })
      .expect(200);
    await flush();

    const events = typesOf(agentId).filter((e) => e.type.startsWith('run.'));
    expect(events[0]).toMatchObject({ type: 'run.started', source: 'manual' });
    expect(
      events.flatMap((e) => (e.type === 'run.state' ? [e.state] : [])),
    ).toEqual(['perceiving', 'reasoning', 'achieved']);
    expect(events.at(-1)).toMatchObject({
      type: 'run.finished',
      state: 'achieved',
    });
    expect(published.every((item) => item.accountId === flow.a.id)).toBe(true);
    // The input and the answer never travel in the telemetry.
    expect(JSON.stringify(published)).not.toMatch(/Say hello|"hello"/);

    const body = await snapshot();
    expect(body.agents).toHaveLength(1);
    expect(body.agents[0]).toMatchObject({
      id: agentId,
      status: 'active',
      activeRunCount: 0,
      lastRun: { state: 'achieved', source: 'manual' },
    });
  });

  it('[flow:telemetry] shows a run waiting for approval in the snapshot and then each decision', async () => {
    const agentId = await flow.createAgent({
      requiresApproval: true,
      executionMode: 'loop',
    });
    generate.mockResolvedValueOnce(say('1. Answer.'));
    const parked = (
      await flow.api
        .post(`/agents/${agentId}/run`)
        .send({ input: 'Plan it' })
        .expect(202)
    ).body as { runId: string };
    await flush();
    expect((await snapshot()).agents[0]).toMatchObject({
      activeRunCount: 1,
      activeRuns: [{ state: 'awaiting_approval', approval: 'pending' }],
    });

    generate.mockResolvedValueOnce(finish('done'));
    await flow.api
      .post(`/agents/${agentId}/runs/${parked.runId}/approve`)
      .expect(200);
    await flush();
    const states = typesOf(agentId).flatMap((e) =>
      e.type === 'run.state' ? [e.state] : [],
    );
    expect(states).toEqual([
      'planning',
      'awaiting_approval',
      'perceiving',
      'reasoning',
      'achieved',
    ]);
  });

  it('[flow:telemetry] announces an agent created, renamed, deactivated and removed on both channels', async () => {
    const agentId = await flow.createAgent();
    await flow.api
      .patch(`/agents/${agentId}`)
      .send({ name: 'Renamed', status: 'draft' })
      .expect(200);
    await flow.api.delete(`/agents/${agentId}`).expect(204);
    await flush();

    const account = published
      .filter((item) => item.channel === 'account')
      .map((item) => item.event);
    expect(account.map((event) => event.type)).toEqual([
      'agent.created',
      'agent.updated',
      'agent.removed',
    ]);
    expect(account[1]).toMatchObject({ name: 'Renamed', status: 'inactive' });
    const own = published
      .filter((item) => item.channel === 'agent')
      .map((item) => item.event.type);
    expect(own).toEqual(['agent.updated', 'agent.removed']);
    expect((await snapshot()).agents).toEqual([]);
  });

  it('[flow:telemetry] never shows the agents of an account to another one', async () => {
    await flow.createAgent();
    const other = await signUpAndLogin(flow.env, 'other-telemetry@example.com');
    const response = await request(flow.env.http())
      .get('/telemetry/agents')
      .set('Cookie', other.cookie)
      .expect(200);
    expect((response.body as LiveSnapshot).agents).toEqual([]);
    expect(published.some((item) => item.accountId === other.id)).toBe(false);
  });
});
