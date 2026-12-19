import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
} from '@nestjs/common';
import { z } from 'zod';
import { AgentsRepository } from '../agents/agents.repository.js';
import { AuthService } from '../auth/auth.service.js';
import { SecurityLog } from '../auth/security-log.js';
import { TELEMETRY_CONFIG, type TelemetryConfig } from './telemetry.config.js';
import { TelemetryService } from './telemetry.service.js';
import {
  CLOSE_LIMIT,
  CLOSE_SESSION_ENDED,
  CLOSE_SLOW_CLIENT,
  CLOSE_SHUTDOWN,
  isTerminalRunState,
  type PublishedTelemetry,
  type TelemetryEvent,
} from './telemetry.types.js';

/** The part of a WebSocket the hub needs; keeps the routing logic free of `ws`. */
export interface TelemetrySocket {
  send(data: string): void;
  close(code: number, reason?: string): void;
  readonly bufferedAmount: number;
}

export type ServerMessage = { event: string; data: unknown };

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const subscriptionSchema = z.union([
  z.object({ channel: z.literal('account') }),
  z.object({ channel: z.literal('agent'), agentId: z.string().max(64) }),
]);

/** Window of the per-agent event rate (spec 026, CA18). */
const RATE_WINDOW_MS = 1000;
/** A rate-limit security event is written at most this often per connection. */
const RATE_LOG_EVERY_MS = 10_000;

type RateState = {
  /** Which channel the events of this key travel on. */
  channel: 'agent' | 'account';
  sentAt: number[];
  pending: TelemetryEvent | undefined;
  timer: NodeJS.Timeout | undefined;
};

export type TelemetryConnection = {
  readonly id: number;
  readonly accountId: string;
  readonly token: string;
  readonly socket: TelemetrySocket;
  readonly agents: Set<string>;
  account: boolean;
  closed: boolean;
  readonly rates: Map<string, RateState>;
  lastRateLog: number;
};

/**
 * Events that must never be grouped away: the final state of a run, a run
 * parked for approval, a new run and agent creation, change or removal (CA18).
 */
function isSticky(event: TelemetryEvent): boolean {
  switch (event.type) {
    case 'run.state':
      return (
        isTerminalRunState(event.state) || event.state === 'awaiting_approval'
      );
    case 'run.started':
    case 'run.finished':
    case 'agent.created':
    case 'agent.updated':
    case 'agent.removed':
    case 'chain.triggered':
      return true;
  }
}

/**
 * Connections, subscriptions and delivery of the live telemetry (spec 026).
 * Authorization is checked twice on delivery: the event carries its account and
 * only connections of that account with a matching subscription receive it.
 */
@Injectable()
export class TelemetryHub implements OnModuleDestroy {
  private readonly logger = new Logger(TelemetryHub.name);
  private readonly connections = new Set<TelemetryConnection>();
  private nextId = 1;
  private readonly unsubscribe: () => void;
  private readonly sessionTimer: NodeJS.Timeout;

  constructor(
    private readonly telemetry: TelemetryService,
    private readonly agents: AgentsRepository,
    private readonly auth: AuthService,
    private readonly securityLog: SecurityLog,
    @Inject(TELEMETRY_CONFIG) private readonly config: TelemetryConfig,
  ) {
    this.unsubscribe = this.telemetry.subscribe((published) =>
      this.route(published),
    );
    // CA12: a session that ended closes the connection within this interval.
    this.sessionTimer = setInterval(() => {
      void this.checkSessions();
    }, this.config.sessionCheckIntervalMs);
    this.sessionTimer.unref();
  }

  get size(): number {
    return this.connections.size;
  }

  /** Whether the account may open one more connection (checked before the handshake). */
  canConnect(accountId: string): boolean {
    let count = 0;
    for (const connection of this.connections) {
      if (connection.accountId === accountId) count += 1;
    }
    return count < this.config.maxConnectionsPerAccount;
  }

  open(
    socket: TelemetrySocket,
    accountId: string,
    token: string,
  ): TelemetryConnection | null {
    if (!this.canConnect(accountId)) {
      this.securityLog.event('telemetry_refused', {
        accountId,
        reason: 'connection_limit',
      });
      socket.close(CLOSE_LIMIT, 'connection_limit');
      return null;
    }
    const connection: TelemetryConnection = {
      id: this.nextId++,
      accountId,
      token,
      socket,
      agents: new Set(),
      account: false,
      closed: false,
      rates: new Map(),
      lastRateLog: 0,
    };
    this.connections.add(connection);
    this.securityLog.event('telemetry_opened', { accountId });
    return connection;
  }

  /** Ends everything the connection holds (CA15). Safe to call twice. */
  release(connection: TelemetryConnection, reason = 'client_closed'): void {
    if (connection.closed) return;
    connection.closed = true;
    this.connections.delete(connection);
    connection.agents.clear();
    connection.account = false;
    for (const state of connection.rates.values()) {
      if (state.timer) clearTimeout(state.timer);
    }
    connection.rates.clear();
    this.securityLog.event('telemetry_closed', {
      accountId: connection.accountId,
      reason,
    });
  }

  /** Closes a connection from the server side and releases it. */
  private terminate(
    connection: TelemetryConnection,
    code: number,
    reason: string,
  ): void {
    this.release(connection, reason);
    try {
      connection.socket.close(code, reason);
    } catch {
      // Already gone.
    }
  }

  async subscribe(
    connection: TelemetryConnection,
    payload: unknown,
  ): Promise<ServerMessage> {
    const parsed = subscriptionSchema.safeParse(payload);
    if (!parsed.success) return refusal(null, null, 'invalid_request');
    const request = parsed.data;

    if (request.channel === 'account') {
      connection.account = true;
      return {
        event: 'subscribed',
        data: {
          channel: 'account',
          seq: this.telemetry.lastSeq(
            this.telemetry.accountKey(connection.accountId),
          ),
        },
      };
    }

    const { agentId } = request;
    if (
      !connection.agents.has(agentId) &&
      connection.agents.size >= this.config.maxSubscriptionsPerConnection
    ) {
      this.securityLog.event('telemetry_subscription_refused', {
        accountId: connection.accountId,
        reason: 'subscription_limit',
      });
      return refusal('agent', agentId, 'subscription_limit');
    }
    // An agent of another account and one that does not exist are refused
    // the same way (spec 016, CA8).
    const agent = UUID_REGEX.test(agentId)
      ? await this.agents.findById(agentId)
      : null;
    if (connection.closed) return refusal('agent', agentId, 'not_found');
    if (!agent || agent.ownerId !== connection.accountId) {
      this.securityLog.event('telemetry_subscription_refused', {
        accountId: connection.accountId,
        reason: 'not_found',
      });
      return refusal('agent', agentId, 'not_found');
    }
    connection.agents.add(agentId);
    return {
      event: 'subscribed',
      data: {
        channel: 'agent',
        agentId,
        seq: this.telemetry.lastSeq(agentId),
      },
    };
  }

  unsubscribeFrom(
    connection: TelemetryConnection,
    payload: unknown,
  ): ServerMessage {
    const parsed = subscriptionSchema.safeParse(payload);
    if (!parsed.success) return refusal(null, null, 'invalid_request');
    if (parsed.data.channel === 'account') {
      connection.account = false;
      return { event: 'unsubscribed', data: { channel: 'account' } };
    }
    connection.agents.delete(parsed.data.agentId);
    const state = connection.rates.get(parsed.data.agentId);
    if (state?.timer) clearTimeout(state.timer);
    connection.rates.delete(parsed.data.agentId);
    return {
      event: 'unsubscribed',
      data: { channel: 'agent', agentId: parsed.data.agentId },
    };
  }

  private route({ channel, accountId, event }: PublishedTelemetry): void {
    for (const connection of [...this.connections]) {
      if (connection.accountId !== accountId || connection.closed) continue;
      if (channel === 'account') {
        if (connection.account) this.deliver(connection, 'account', event);
      } else if (connection.agents.has(event.agentId)) {
        this.deliver(connection, event.agentId, event);
        if (event.type === 'agent.removed') {
          connection.agents.delete(event.agentId);
        }
      }
    }
  }

  private deliver(
    connection: TelemetryConnection,
    key: string,
    event: TelemetryEvent,
  ): void {
    const now = Date.now();
    let state = connection.rates.get(key);
    if (!state) {
      state = {
        channel: key === 'account' ? 'account' : 'agent',
        sentAt: [],
        pending: undefined,
        timer: undefined,
      };
      connection.rates.set(key, state);
    }
    state.sentAt = state.sentAt.filter((at) => now - at < RATE_WINDOW_MS);

    if (isSticky(event)) {
      // The newest sticky event supersedes anything grouped before it.
      state.pending = undefined;
      this.send(connection, state, event, now);
      return;
    }
    if (state.sentAt.length < this.config.maxEventsPerSecond) {
      this.send(connection, state, event, now);
      return;
    }
    // Over the limit: keep only the latest state and send it when the window frees up.
    state.pending = event;
    if (now - connection.lastRateLog >= RATE_LOG_EVERY_MS) {
      connection.lastRateLog = now;
      this.securityLog.event('telemetry_rate_limited', {
        accountId: connection.accountId,
        reason: 'events_per_second',
      });
    }
    if (!state.timer) {
      const oldest = state.sentAt[0] ?? now;
      const wait = Math.max(1, RATE_WINDOW_MS - (now - oldest) + 1);
      state.timer = setTimeout(() => this.flush(connection, state), wait);
      state.timer.unref();
    }
  }

  private flush(connection: TelemetryConnection, state: RateState): void {
    state.timer = undefined;
    if (connection.closed || !state.pending) return;
    const event = state.pending;
    state.pending = undefined;
    const now = Date.now();
    state.sentAt = state.sentAt.filter((at) => now - at < RATE_WINDOW_MS);
    this.send(connection, state, event, now);
  }

  private send(
    connection: TelemetryConnection,
    state: RateState,
    event: TelemetryEvent,
    now: number,
  ): void {
    if (connection.socket.bufferedAmount > this.config.maxBufferedBytes) {
      // A client that does not read must not hold memory of the API (CA16).
      this.securityLog.event('telemetry_refused', {
        accountId: connection.accountId,
        reason: 'slow_client',
      });
      this.terminate(connection, CLOSE_SLOW_CLIENT, 'slow_client');
      return;
    }
    try {
      connection.socket.send(
        JSON.stringify({
          event: 'telemetry',
          // Seq counters are per channel: a client orders by (channel, agent).
          channel: state.channel,
          data: event,
        }),
      );
      state.sentAt.push(now);
    } catch (error) {
      this.logger.warn(
        `Telemetry send failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  /** Closes every connection whose session no longer exists (CA12). */
  async checkSessions(): Promise<void> {
    for (const connection of [...this.connections]) {
      try {
        const principal = await this.auth.authenticate(connection.token);
        if (!principal || principal.id !== connection.accountId) {
          this.terminate(connection, CLOSE_SESSION_ENDED, 'session_ended');
        }
      } catch (error) {
        // The session store is unavailable: keep the connection, try again later.
        this.logger.warn(
          `Telemetry session check failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  onModuleDestroy(): void {
    this.unsubscribe();
    clearInterval(this.sessionTimer);
    for (const connection of [...this.connections]) {
      this.terminate(connection, CLOSE_SHUTDOWN, 'going_away');
    }
  }
}

function refusal(
  channel: 'agent' | 'account' | null,
  agentId: string | null,
  reason: string,
): ServerMessage {
  return {
    event: 'refused',
    data: {
      ...(channel ? { channel } : {}),
      ...(agentId ? { agentId } : {}),
      reason,
    },
  };
}
