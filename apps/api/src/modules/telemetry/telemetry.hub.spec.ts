import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TelemetryConfig } from './telemetry.config.js';
import { TelemetryHub, type TelemetrySocket } from './telemetry.hub.js';
import { TelemetryService } from './telemetry.service.js';
import { CLOSE_SESSION_ENDED, CLOSE_SLOW_CLIENT } from './telemetry.types.js';

const ACCOUNT_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const ACCOUNT_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const AGENT_A = '11111111-1111-4111-8111-111111111111';
const AGENT_A2 = '11111111-1111-4111-8111-111111111112';
const AGENT_B = '22222222-2222-4222-8222-222222222222';

class FakeSocket implements TelemetrySocket {
  readonly sent: {
    event: string;
    channel?: string;
    data: Record<string, unknown>;
  }[] = [];
  closed: { code: number; reason?: string } | null = null;
  bufferedAmount = 0;
  send(data: string): void {
    this.sent.push(JSON.parse(data) as never);
  }
  close(code: number, reason?: string): void {
    this.closed = { code, ...(reason ? { reason } : {}) };
  }
  get events(): Record<string, unknown>[] {
    return this.sent.map((message) => message.data);
  }
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

const config: TelemetryConfig = {
  maxConnectionsPerAccount: 2,
  maxSubscriptionsPerConnection: 2,
  maxEventsPerSecond: 3,
  sessionCheckIntervalMs: 60_000,
  maxBufferedBytes: 1000,
};

describe('TelemetryHub (spec 026)', () => {
  let bus: TelemetryService;
  let hub: TelemetryHub;
  let securityEvents: { type: string; fields: unknown }[];
  let sessions: Map<string, string>;
  const owners: Record<string, string> = {
    [AGENT_A]: ACCOUNT_A,
    [AGENT_A2]: ACCOUNT_A,
    [AGENT_B]: ACCOUNT_B,
  };

  beforeEach(() => {
    bus = new TelemetryService();
    securityEvents = [];
    sessions = new Map([
      ['token-a', ACCOUNT_A],
      ['token-b', ACCOUNT_B],
    ]);
    hub = new TelemetryHub(
      bus,
      {
        findById: (id: string) =>
          Promise.resolve(owners[id] ? { id, ownerId: owners[id] } : null),
      } as never,
      {
        authenticate: (token: string) => {
          const id = sessions.get(token);
          return Promise.resolve(id ? { id } : null);
        },
      } as never,
      {
        event: (type: string, fields: unknown) =>
          securityEvents.push({ type, fields }),
      } as never,
      config,
    );
  });
  afterEach(() => hub.onModuleDestroy());

  const connect = (account = ACCOUNT_A, token = 'token-a') => {
    const socket = new FakeSocket();
    const connection = hub.open(socket, account, token);
    if (!connection) throw new Error('refused');
    return { socket, connection };
  };
  const state = (agentId: string, to = 'reasoning' as const) =>
    bus.publishAgent(owners[agentId] ?? null, agentId, {
      type: 'run.state',
      runId: 'r1',
      source: 'manual',
      originAgentId: null,
      startedAt: '2026-12-17T10:00:00.000Z',
      state: to,
      previousState: 'perceiving',
      reason: 'step',
      action: null,
      observation: null,
      iteration: 1,
      approval: null,
      blocked: null,
    });

  it('delivers an agent event only to the subscribers of THAT agent (CA10)', async () => {
    const one = connect();
    const two = connect();
    await hub.subscribe(one.connection, { channel: 'agent', agentId: AGENT_A });
    await hub.subscribe(two.connection, {
      channel: 'agent',
      agentId: AGENT_A2,
    });
    state(AGENT_A);
    await flush();
    expect(one.socket.events).toHaveLength(1);
    expect(one.socket.events[0]).toMatchObject({ agentId: AGENT_A });
    expect(one.socket.sent[0]?.channel).toBe('agent');
    expect(two.socket.events).toHaveLength(0);
  });

  it('never delivers the account channel across accounts (CA10)', async () => {
    const mine = connect(ACCOUNT_A, 'token-a');
    const theirs = connect(ACCOUNT_B, 'token-b');
    await hub.subscribe(mine.connection, { channel: 'account' });
    await hub.subscribe(theirs.connection, { channel: 'account' });
    bus.publishAccount(ACCOUNT_B, AGENT_B, {
      type: 'agent.created',
      name: 'B',
      status: 'active',
    });
    await flush();
    expect(mine.socket.events).toHaveLength(0);
    expect(theirs.socket.events).toHaveLength(1);
    expect(theirs.socket.sent[0]?.channel).toBe('account');
  });

  it('refuses another account and an unknown agent in the same way, and logs it without the id (CA11)', async () => {
    const { connection } = connect();
    const foreign = await hub.subscribe(connection, {
      channel: 'agent',
      agentId: AGENT_B,
    });
    const unknown = await hub.subscribe(connection, {
      channel: 'agent',
      agentId: '99999999-9999-4999-8999-999999999999',
    });
    const malformed = await hub.subscribe(connection, {
      channel: 'agent',
      agentId: 'not-a-uuid',
    });
    expect(foreign.event).toBe('refused');
    expect(foreign.data).toMatchObject({ reason: 'not_found' });
    expect({ ...(unknown.data as object), agentId: undefined }).toEqual({
      ...(foreign.data as object),
      agentId: undefined,
    });
    expect(malformed.data).toMatchObject({ reason: 'not_found' });
    state(AGENT_B);
    await flush();
    expect(connection.agents.size).toBe(0);
    const refused = securityEvents.filter(
      (item) => item.type === 'telemetry_subscription_refused',
    );
    expect(refused).toHaveLength(3);
    expect(JSON.stringify(refused)).not.toContain(AGENT_B);
  });

  it('refuses a connection over the account limit and logs it (CA18)', () => {
    connect();
    connect();
    expect(hub.canConnect(ACCOUNT_A)).toBe(false);
    expect(hub.canConnect(ACCOUNT_B)).toBe(true);
    const extra = new FakeSocket();
    expect(hub.open(extra, ACCOUNT_A, 'token-a')).toBeNull();
    expect(extra.closed?.code).toBe(4429);
    expect(securityEvents.map((item) => item.type)).toContain(
      'telemetry_refused',
    );
    // The existing connections keep working.
    expect(hub.size).toBe(2);
  });

  it('refuses a subscription over the limit and keeps the existing ones (CA18)', async () => {
    const { connection, socket } = connect();
    await hub.subscribe(connection, { channel: 'agent', agentId: AGENT_A });
    await hub.subscribe(connection, { channel: 'agent', agentId: AGENT_A2 });
    const over = await hub.subscribe(connection, {
      channel: 'agent',
      agentId: '33333333-3333-4333-8333-333333333333',
    });
    expect(over.data).toMatchObject({ reason: 'subscription_limit' });
    // Re-subscribing to one already held is not "one more".
    const again = await hub.subscribe(connection, {
      channel: 'agent',
      agentId: AGENT_A,
    });
    expect(again.event).toBe('subscribed');
    state(AGENT_A);
    await flush();
    expect(socket.events).toHaveLength(1);
  });

  it('groups intermediate states over the rate limit but never loses the final one (CA18)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    try {
      const { connection, socket } = connect();
      await hub.subscribe(connection, { channel: 'agent', agentId: AGENT_A });
      for (let i = 0; i < 10; i += 1) {
        // Drives the hub the way the bus does, without waiting for setImmediate.
        (hub as unknown as { route: (published: unknown) => void }).route({
          channel: 'agent',
          accountId: ACCOUNT_A,
          event: {
            type: 'run.state',
            agentId: AGENT_A,
            seq: i + 1,
            at: 'now',
            runId: 'r1',
            source: 'manual',
            originAgentId: null,
            startedAt: 'x',
            state: 'reasoning',
            previousState: 'perceiving',
            reason: `step ${i}`,
            action: null,
            observation: null,
            iteration: i,
            approval: null,
            blocked: null,
          },
        });
      }
      expect(socket.events).toHaveLength(3);
      (hub as unknown as { route: (published: unknown) => void }).route({
        channel: 'agent',
        accountId: ACCOUNT_A,
        event: {
          type: 'run.state',
          agentId: AGENT_A,
          seq: 11,
          at: 'now',
          runId: 'r1',
          source: 'manual',
          originAgentId: null,
          startedAt: 'x',
          state: 'achieved',
          previousState: 'reasoning',
          reason: 'done',
          action: null,
          observation: null,
          iteration: 1,
          approval: null,
          blocked: null,
        },
      });
      // The final state goes through at once, over the limit.
      expect(socket.events.at(-1)).toMatchObject({ state: 'achieved' });
      await vi.advanceTimersByTimeAsync(1500);
      // The grouped intermediate state was superseded by the final one.
      expect(socket.events).toHaveLength(4);
      expect(
        securityEvents.filter((item) => item.type === 'telemetry_rate_limited'),
      ).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('flushes the latest grouped state when the window frees up (CA18)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    try {
      const { connection, socket } = connect();
      await hub.subscribe(connection, { channel: 'agent', agentId: AGENT_A });
      for (let i = 0; i < 6; i += 1) {
        (hub as unknown as { route: (published: unknown) => void }).route({
          channel: 'agent',
          accountId: ACCOUNT_A,
          event: {
            type: 'run.state',
            agentId: AGENT_A,
            seq: i + 1,
            at: 'now',
            runId: 'r1',
            source: 'manual',
            originAgentId: null,
            startedAt: 'x',
            state: 'reasoning',
            previousState: 'perceiving',
            reason: `step ${i}`,
            action: null,
            observation: null,
            iteration: i,
            approval: null,
            blocked: null,
          },
        });
      }
      await vi.advanceTimersByTimeAsync(1500);
      expect(socket.events).toHaveLength(4);
      expect(socket.events.at(-1)).toMatchObject({ reason: 'step 5' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('disconnects a client that does not read, without touching the others (CA16)', async () => {
    const slow = connect();
    const healthy = connect();
    await hub.subscribe(slow.connection, {
      channel: 'agent',
      agentId: AGENT_A,
    });
    await hub.subscribe(healthy.connection, {
      channel: 'agent',
      agentId: AGENT_A,
    });
    slow.socket.bufferedAmount = 5000;
    state(AGENT_A);
    await flush();
    expect(slow.socket.closed?.code).toBe(CLOSE_SLOW_CLIENT);
    expect(healthy.socket.events).toHaveLength(1);
    expect(hub.size).toBe(1);
  });

  it('survives a socket whose send throws (CA16)', async () => {
    const broken = connect();
    broken.socket.send = () => {
      throw new Error('socket gone');
    };
    const healthy = connect();
    await hub.subscribe(broken.connection, {
      channel: 'agent',
      agentId: AGENT_A,
    });
    await hub.subscribe(healthy.connection, {
      channel: 'agent',
      agentId: AGENT_A,
    });
    expect(() => state(AGENT_A)).not.toThrow();
    await flush();
    expect(healthy.socket.events).toHaveLength(1);
  });

  it('closes a connection whose session ended, and keeps the live ones (CA12)', async () => {
    const ended = connect(ACCOUNT_A, 'token-a');
    const alive = connect(ACCOUNT_B, 'token-b');
    sessions.delete('token-a');
    await hub.checkSessions();
    expect(ended.socket.closed?.code).toBe(CLOSE_SESSION_ENDED);
    expect(alive.socket.closed).toBeNull();
    expect(hub.size).toBe(1);
  });

  it('keeps connections when the session store is down (checked again later)', async () => {
    const { socket } = connect();
    const failing = hub as unknown as { auth: { authenticate: () => never } };
    failing.auth = {
      authenticate: () => {
        throw new Error('db down');
      },
    };
    await hub.checkSessions();
    expect(socket.closed).toBeNull();
  });

  it('releases subscriptions on close and stops delivering (CA15)', async () => {
    const { connection, socket } = connect();
    await hub.subscribe(connection, { channel: 'agent', agentId: AGENT_A });
    await hub.subscribe(connection, { channel: 'account' });
    hub.release(connection);
    hub.release(connection);
    expect(hub.size).toBe(0);
    expect(connection.agents.size).toBe(0);
    state(AGENT_A);
    await flush();
    expect(socket.events).toHaveLength(0);
    expect(
      securityEvents.filter((item) => item.type === 'telemetry_closed'),
    ).toHaveLength(1);
  });

  it('drops the subscription of a removed agent after delivering the removal', async () => {
    const { connection, socket } = connect();
    await hub.subscribe(connection, { channel: 'agent', agentId: AGENT_A });
    bus.publishAgent(ACCOUNT_A, AGENT_A, { type: 'agent.removed' });
    await flush();
    expect(socket.events[0]).toMatchObject({ type: 'agent.removed' });
    expect(connection.agents.has(AGENT_A)).toBe(false);
  });

  it('unsubscribes and answers an invalid request without failing', async () => {
    const { connection } = connect();
    await hub.subscribe(connection, { channel: 'agent', agentId: AGENT_A });
    expect(
      hub.unsubscribeFrom(connection, { channel: 'agent', agentId: AGENT_A })
        .event,
    ).toBe('unsubscribed');
    expect(connection.agents.size).toBe(0);
    const invalid = await hub.subscribe(connection, { channel: 'nope' });
    expect(invalid).toMatchObject({
      event: 'refused',
      data: { reason: 'invalid_request' },
    });
  });

  it('puts no content of a run in what it logs (CA13)', async () => {
    const { connection } = connect();
    await hub.subscribe(connection, { channel: 'agent', agentId: AGENT_B });
    expect(JSON.stringify(securityEvents)).not.toMatch(/token-a|secret/);
  });
});
