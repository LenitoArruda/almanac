import { describe, expect, it } from 'vitest';
import type { RunTransition } from '../agents/agent-loop.js';
import {
  MAX_TELEMETRY_TEXT,
  RunTelemetry,
  approvalOf,
  clipTelemetryText,
  describeAction,
} from './run-telemetry.js';
import { TelemetryService } from './telemetry.service.js';
import type { PublishedTelemetry } from './telemetry.types.js';

const flush = () => new Promise((resolve) => setImmediate(resolve));

function collect(bus: TelemetryService): PublishedTelemetry[] {
  const seen: PublishedTelemetry[] = [];
  bus.subscribe((published) => seen.push(published));
  return seen;
}

const transition = (
  from: RunTransition['from'],
  to: RunTransition['to'],
  extra: Partial<RunTransition> = {},
): RunTransition => ({
  from,
  to,
  reason: `${from ?? 'start'} to ${to}`,
  at: '2026-12-17T10:00:00.000Z',
  iteration: 1,
  ...extra,
});

describe('clipTelemetryText / describeAction (CA13)', () => {
  it('truncates long text with an ellipsis and masks secrets', () => {
    const long = 'x'.repeat(MAX_TELEMETRY_TEXT * 3);
    const clipped = clipTelemetryText(long) ?? '';
    expect(clipped.length).toBe(MAX_TELEMETRY_TEXT);
    expect(clipped.endsWith('…')).toBe(true);
    expect(clipTelemetryText('use sk-abc123XYZabc123 now')).not.toContain(
      'sk-abc123XYZabc123',
    );
    expect(clipTelemetryText('  \n ')).toBeNull();
    expect(clipTelemetryText(undefined)).toBeNull();
  });

  it('describes an action as the tool and compact arguments', () => {
    expect(
      describeAction({ tool: 'rag.search', args: { query: 'refund policy' } }),
    ).toBe('rag.search {"query":"refund policy"}');
    expect(describeAction({ tool: 'memory.recall', args: undefined })).toBe(
      'memory.recall',
    );
    expect(describeAction(undefined)).toBeNull();
    const huge = describeAction({ tool: 't', args: { a: 'y'.repeat(5000) } });
    expect(huge?.length).toBeLessThanOrEqual(MAX_TELEMETRY_TEXT);
  });
});

describe('approvalOf (CA5)', () => {
  it('names the approval gate steps in order', () => {
    expect(approvalOf('planning', 'awaiting_approval')).toBe('pending');
    expect(approvalOf('awaiting_approval', 'perceiving')).toBe('approved');
    expect(approvalOf('awaiting_approval', 'rejected')).toBe('rejected');
    expect(approvalOf('perceiving', 'reasoning')).toBeNull();
  });
});

describe('RunTelemetry (spec 026)', () => {
  const context = {
    accountId: 'acc',
    agentId: 'agent-1',
    runId: 'run-1',
    source: 'webhook' as const,
    originAgentId: null,
  };

  it('emits started, then non-terminal states, then the final state once and the finish (CA3, CA7)', async () => {
    const bus = new TelemetryService();
    const seen = collect(bus);
    const run = new RunTelemetry(bus, context);
    const steps = [
      transition(null, 'perceiving'),
      transition('perceiving', 'reasoning'),
      transition('reasoning', 'achieved'),
    ];
    run.started();
    for (const step of steps) run.transition(step);
    run.finish({
      state: 'achieved',
      transitions: steps,
      durationMs: 1200,
      iterations: 1,
      inputTokens: 10,
      outputTokens: 5,
    });
    await flush();
    const events = seen.map((item) => item.event);
    expect(events.map((event) => event.type)).toEqual([
      'run.started',
      'run.state',
      'run.state',
      'run.state',
      'run.finished',
    ]);
    expect(events.map((event) => event.seq)).toEqual(
      [...events.map((event) => event.seq)].sort((a, b) => a - b),
    );
    expect(events[3]).toMatchObject({ state: 'achieved' });
    expect(events[4]).toMatchObject({
      state: 'achieved',
      durationMs: 1200,
      inputTokens: 10,
      outputTokens: 5,
    });
    // Every run event says where the run came from (CA4).
    for (const event of events) {
      expect(event).toMatchObject({ source: 'webhook', runId: 'run-1' });
    }
  });

  it('reports a block with stage and category only, never content (CA6)', async () => {
    const bus = new TelemetryService();
    const seen = collect(bus);
    const run = new RunTelemetry(bus, context);
    const steps = [
      transition(null, 'perceiving'),
      transition('perceiving', 'blocked', {
        reason: 'output blocked by a guardrail (credentials)',
      }),
    ];
    run.finish({
      state: 'blocked',
      transitions: steps,
      durationMs: 5,
      iterations: 0,
      block: { stage: 'output', category: 'credentials' },
    });
    await flush();
    const state = seen[0]?.event;
    expect(state).toMatchObject({
      type: 'run.state',
      state: 'blocked',
      blocked: { stage: 'output', category: 'credentials' },
    });
    const wire = JSON.stringify(seen.map((item) => item.event));
    expect(wire).not.toMatch(/"(answer|input|output|plan|error)":/);
  });

  it('marks the approval steps and the rejection (CA5)', async () => {
    const bus = new TelemetryService();
    const seen = collect(bus);
    const run = new RunTelemetry(bus, { ...context, source: 'manual' });
    run.transition(transition(null, 'planning'));
    run.transition(transition('planning', 'awaiting_approval'));
    run.transition(transition('awaiting_approval', 'perceiving'));
    run.finish({
      state: 'rejected',
      transitions: [transition('awaiting_approval', 'rejected')],
      durationMs: 0,
      iterations: 0,
    });
    await flush();
    const approvals = seen
      .map((item) => item.event)
      .filter((event) => event.type === 'run.state')
      .map((event) => (event.type === 'run.state' ? event.approval : null));
    expect(approvals).toEqual([null, 'pending', 'approved', 'rejected']);
  });

  it('never throws and stays silent without a bus', () => {
    const quiet = new RunTelemetry(undefined, context);
    expect(() => quiet.started()).not.toThrow();
    const broken = new TelemetryService();
    broken.publishAgent = () => {
      throw new Error('bus down');
    };
    const run = new RunTelemetry(broken, context);
    expect(() => run.started()).not.toThrow();
  });
});
