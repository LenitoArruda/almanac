import { Injectable, Logger } from '@nestjs/common';
import type {
  PublishedTelemetry,
  TelemetryChannel,
  TelemetryEvent,
  TelemetryEventBody,
} from './telemetry.types.js';

export type TelemetryListener = (published: PublishedTelemetry) => void;

const ACCOUNT_KEY = (accountId: string) => `account:${accountId}`;

/**
 * In-process telemetry bus (spec 026). Publishing never throws and never waits
 * for a subscriber: delivery runs on a later tick and a failing listener is
 * logged and skipped, so a slow or broken client cannot touch a run (CA16).
 * State lives in this process only: one API instance (spec 017, risk 026).
 */
@Injectable()
export class TelemetryService {
  private readonly logger = new Logger(TelemetryService.name);
  private readonly listeners = new Set<TelemetryListener>();
  private readonly lastSeqByKey = new Map<string, number>();

  /** Listeners are called with every event; routing by account and subscription is theirs. */
  subscribe(listener: TelemetryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * The last `seq` issued for an agent id, or `account:<id>`; 0 when none yet.
   * A snapshot reads it before its own queries, so it never claims to include
   * an event it does not.
   */
  lastSeq(key: string): number {
    return this.lastSeqByKey.get(key) ?? 0;
  }

  accountKey(accountId: string): string {
    return ACCOUNT_KEY(accountId);
  }

  /** An event on the channel of one agent. `accountId` null (legacy agents) is not published. */
  publishAgent(
    accountId: string | null,
    agentId: string,
    body: TelemetryEventBody,
  ): void {
    this.publish('agent', accountId, agentId, agentId, body);
  }

  /** An event on the channel of the account (agent created, updated or removed). */
  publishAccount(
    accountId: string | null,
    agentId: string,
    body: Extract<
      TelemetryEventBody,
      { type: 'agent.created' | 'agent.updated' | 'agent.removed' }
    >,
  ): void {
    if (!accountId) return;
    this.publish('account', accountId, agentId, ACCOUNT_KEY(accountId), body);
  }

  private publish(
    channel: TelemetryChannel,
    accountId: string | null,
    agentId: string,
    key: string,
    body: TelemetryEventBody,
  ): void {
    if (!accountId) return;
    try {
      // Time-based and strictly increasing: still ordered after an API restart,
      // when the in-memory counter starts over (a client keeps its last seq).
      const seq = Math.max(Date.now(), (this.lastSeqByKey.get(key) ?? 0) + 1);
      this.lastSeqByKey.set(key, seq);
      const event = {
        ...body,
        agentId,
        seq,
        at: new Date().toISOString(),
      } as TelemetryEvent;
      if (this.listeners.size === 0) return;
      const published: PublishedTelemetry = { channel, accountId, event };
      setImmediate(() => this.deliver(published));
    } catch (error) {
      this.logger.warn(
        `Telemetry event dropped: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private deliver(published: PublishedTelemetry): void {
    for (const listener of [...this.listeners]) {
      try {
        listener(published);
      } catch (error) {
        this.logger.warn(
          `Telemetry listener failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }
}
