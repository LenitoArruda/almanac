import { describe, expect, it, vi } from 'vitest';
import { TelemetryService } from './telemetry.service.js';
import type { PublishedTelemetry } from './telemetry.types.js';

const flush = () => new Promise((resolve) => setImmediate(resolve));

describe('TelemetryService (spec 026)', () => {
  it('stamps a strictly increasing seq per agent, even for events in the same millisecond (CA9)', () => {
    const bus = new TelemetryService();
    for (let i = 0; i < 50; i += 1) {
      bus.publishAgent('acc', 'agent-a', { type: 'agent.removed' });
    }
    bus.publishAgent('acc', 'agent-b', { type: 'agent.removed' });
    expect(bus.lastSeq('agent-a')).toBeGreaterThan(0);
    const before = bus.lastSeq('agent-a');
    bus.publishAgent('acc', 'agent-a', { type: 'agent.removed' });
    expect(bus.lastSeq('agent-a')).toBeGreaterThan(before);
    // Counters are independent per agent and for the account channel.
    expect(bus.lastSeq(bus.accountKey('acc'))).toBe(0);
    bus.publishAccount('acc', 'agent-a', {
      type: 'agent.created',
      name: 'A',
      status: 'active',
    });
    expect(bus.lastSeq(bus.accountKey('acc'))).toBeGreaterThan(0);
  });

  it('delivers on a later tick: publishing never waits for a listener (CA16)', async () => {
    const bus = new TelemetryService();
    const seen: PublishedTelemetry[] = [];
    bus.subscribe((published) => seen.push(published));
    bus.publishAgent('acc', 'agent-a', { type: 'agent.removed' });
    expect(seen).toHaveLength(0);
    await flush();
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({
      channel: 'agent',
      accountId: 'acc',
      event: { type: 'agent.removed', agentId: 'agent-a' },
    });
  });

  it('survives a listener that throws and still serves the others (CA16)', async () => {
    const bus = new TelemetryService();
    const good = vi.fn();
    bus.subscribe(() => {
      throw new Error('broken client');
    });
    bus.subscribe(good);
    expect(() =>
      bus.publishAgent('acc', 'agent-a', { type: 'agent.removed' }),
    ).not.toThrow();
    await flush();
    expect(good).toHaveBeenCalledTimes(1);
  });

  it('does not publish for an agent without an account (legacy agents)', async () => {
    const bus = new TelemetryService();
    const listener = vi.fn();
    bus.subscribe(listener);
    bus.publishAgent(null, 'agent-a', { type: 'agent.removed' });
    bus.publishAccount(null, 'agent-a', { type: 'agent.removed' });
    await flush();
    expect(listener).not.toHaveBeenCalled();
    expect(bus.lastSeq('agent-a')).toBe(0);
  });

  it('stops delivering after unsubscribe', async () => {
    const bus = new TelemetryService();
    const listener = vi.fn();
    const stop = bus.subscribe(listener);
    stop();
    bus.publishAgent('acc', 'agent-a', { type: 'agent.removed' });
    await flush();
    expect(listener).not.toHaveBeenCalled();
  });
});
