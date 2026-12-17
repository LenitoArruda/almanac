import { describe, expect, it } from 'vitest';
import { InMemoryAgentRuns } from '../agents/agent-runs.store.fake.js';
import type { AgentRecord } from '../agents/agent.types.js';
import { TelemetrySnapshotService } from './telemetry-snapshot.service.js';
import { TelemetryService } from './telemetry.service.js';

const ACCOUNT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const record = (n: number, extra: Partial<AgentRecord> = {}): AgentRecord => ({
  id: `00000000-0000-4000-8000-00000000000${n}`,
  ownerId: ACCOUNT,
  name: `Agent ${n}`,
  description: null,
  instructions: 'secret instructions',
  trigger: null,
  model: 'm',
  temperature: 1,
  status: 'active',
  tools: [],
  executionMode: 'single_shot',
  maxIterations: 5,
  requiresApproval: false,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...extra,
});

function setup(agents: AgentRecord[]) {
  const runs = new InMemoryAgentRuns();
  const telemetry = new TelemetryService();
  const service = new TelemetrySnapshotService(
    {
      findAllByOwner: (owner: string) =>
        Promise.resolve(agents.filter((agent) => agent.ownerId === owner)),
    } as never,
    runs as never,
    telemetry,
  );
  return { runs, telemetry, service };
}

describe('TelemetrySnapshotService (spec 026)', () => {
  it('lists exactly the agents of the account with their status (CA1)', async () => {
    const { service } = setup([
      record(1),
      record(2, { status: 'draft' }),
      record(3, { ownerId: OTHER }),
    ]);
    const snapshot = await service.snapshot(ACCOUNT);
    expect(snapshot.agents.map((agent) => [agent.name, agent.status])).toEqual([
      ['Agent 1', 'active'],
      ['Agent 2', 'inactive'],
    ]);
    expect(snapshot.agents[0]).toMatchObject({
      activeRuns: [],
      activeRunCount: 0,
      lastRun: null,
    });
  });

  it('shows a run in progress and one awaiting approval in the right state, with no event needed (CA1)', async () => {
    const one = record(1);
    const two = record(2);
    const { service, runs } = setup([one, two]);
    const running = await runs.start({
      agentId: one.id,
      source: 'webhook',
      input: 'private input',
    });
    await runs.progress(running, {
      state: 'acting',
      iterations: 1,
      transitions: [
        {
          from: 'reasoning',
          to: 'acting',
          reason: 'call the tool',
          at: '2026-12-17T10:00:00.000Z',
          iteration: 1,
          action: { tool: 'rag.search', args: { query: 'x' } },
        },
      ],
    });
    const parked = await runs.start({
      agentId: two.id,
      source: 'manual',
      input: 'other private input',
      planning: true,
    });
    await runs.awaitApproval(parked, {
      plan: 'private plan',
      transitions: [
        {
          from: 'planning',
          to: 'awaiting_approval',
          reason: 'plan ready',
          at: '2026-12-17T10:00:00.000Z',
          iteration: null,
        },
      ],
      durationMs: 1,
    });
    const snapshot = await service.snapshot(ACCOUNT);
    expect(snapshot.agents[0]?.activeRuns[0]).toMatchObject({
      runId: running,
      state: 'acting',
      source: 'webhook',
      reason: 'call the tool',
      action: 'rag.search {"query":"x"}',
    });
    expect(snapshot.agents[1]?.activeRuns[0]).toMatchObject({
      state: 'awaiting_approval',
      approval: 'pending',
    });
    // Neither the input nor the plan of a run is ever part of the snapshot (CA13).
    expect(JSON.stringify(snapshot)).not.toMatch(
      /private input|private plan|secret instructions/,
    );
  });

  it('keeps the final state visible and counts concurrent runs, most recent first (CA7, CA9)', async () => {
    const one = record(1);
    const { service, runs } = setup([one]);
    const finished = await runs.start({
      agentId: one.id,
      source: 'manual',
      input: 'i',
    });
    await runs.finish(finished, {
      state: 'achieved',
      iterations: 1,
      transitions: [
        {
          from: 'reasoning',
          to: 'achieved',
          reason: 'done',
          at: '2026-12-17T10:00:00.000Z',
          iteration: 1,
        },
      ],
      status: 'succeeded',
      durationMs: 5,
    });
    let snapshot = await service.snapshot(ACCOUNT);
    expect(snapshot.agents[0]).toMatchObject({
      activeRunCount: 0,
      lastRun: { state: 'achieved' },
    });
    await runs.start({ agentId: one.id, source: 'cron', input: 'i' });
    const newest = await runs.start({
      agentId: one.id,
      source: 'webhook',
      input: 'i',
    });
    snapshot = await service.snapshot(ACCOUNT);
    expect(snapshot.agents[0]).toMatchObject({
      activeRunCount: 2,
      lastRun: { runId: newest, state: 'starting' },
    });
  });

  it('lists the target of an enabled "Agent" trigger so chain lines exist on load (spec 029, CA1)', async () => {
    const { service } = setup([
      record(1, {
        trigger: { agent: { enabled: true, agentId: 'target-id' } },
      }),
      record(2, {
        trigger: { agent: { enabled: false, agentId: 'target-id' } },
      }),
      record(3),
    ]);
    const snapshot = await service.snapshot(ACCOUNT);
    expect(snapshot.agents.map((agent) => agent.chainTargetId)).toEqual([
      'target-id',
      null,
      null,
    ]);
  });

  it('reports a block with stage and category only (CA6)', async () => {
    const one = record(1);
    const { service, runs } = setup([one]);
    const id = await runs.start({
      agentId: one.id,
      source: 'manual',
      input: '[withheld]',
    });
    await runs.finish(id, {
      state: 'blocked',
      iterations: 0,
      transitions: [
        {
          from: null,
          to: 'blocked',
          reason: 'input blocked by a guardrail (credentials)',
          at: '2026-12-17T10:00:00.000Z',
          iteration: null,
        },
      ],
      status: 'blocked',
      durationMs: 0,
      block: { stage: 'input', category: 'credentials' },
    });
    const snapshot = await service.snapshot(ACCOUNT);
    expect(snapshot.agents[0]?.lastRun).toMatchObject({
      state: 'blocked',
      blocked: { stage: 'input', category: 'credentials' },
    });
  });

  it('reads the seq of each channel BEFORE the database, so events apply on top without a gap (CA14)', async () => {
    const one = record(1);
    const { service, telemetry, runs } = setup([one]);
    telemetry.publishAgent(ACCOUNT, one.id, { type: 'agent.removed' });
    telemetry.publishAccount(ACCOUNT, one.id, {
      type: 'agent.created',
      name: 'x',
      status: 'active',
    });
    const before = telemetry.lastSeq(one.id);
    const original = runs.findLiveRuns.bind(runs);
    runs.findLiveRuns = async (ids) => {
      // An event published while the snapshot is being built is NOT claimed by it.
      telemetry.publishAgent(ACCOUNT, one.id, { type: 'agent.removed' });
      return original(ids);
    };
    const snapshot = await service.snapshot(ACCOUNT);
    expect(snapshot.agents[0]?.seq).toBe(before);
    expect(telemetry.lastSeq(one.id)).toBeGreaterThan(before);
    expect(snapshot.accountSeq).toBe(
      telemetry.lastSeq(telemetry.accountKey(ACCOUNT)),
    );
  });
});
