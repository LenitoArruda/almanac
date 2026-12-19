import type { RunState, RunTransition } from '../agents/agent-loop.js';
import type { AgentRunSource } from '../agents/agent-runs.repository.js';
import type {
  GuardrailCategory,
  GuardrailStage,
} from '../agents/guardrails.js';
import { maskSecrets } from '../agents/secrets.js';
import type { TelemetryService } from './telemetry.service.js';
import { isTerminalRunState, type LiveApproval } from './telemetry.types.js';

/** Long fields travel truncated; the full text is in the Run history (CA13). */
export const MAX_TELEMETRY_TEXT = 200;

export function clipTelemetryText(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const text = maskSecrets(value).replace(/\s+/g, ' ').trim();
  if (text.length === 0) return null;
  return text.length > MAX_TELEMETRY_TEXT
    ? `${text.slice(0, MAX_TELEMETRY_TEXT - 1)}…`
    : text;
}

/** `tool {"args":...}` of a transition, already masked by the runtime and cut here. */
export function describeAction(action: RunTransition['action']): string | null {
  if (!action) return null;
  let args: string | undefined;
  try {
    args = action.args === undefined ? undefined : JSON.stringify(action.args);
  } catch {
    args = undefined;
  }
  return clipTelemetryText(args ? `${action.tool} ${args}` : action.tool);
}

/** The approval-gate meaning of a transition (spec 015), when it has one. */
export function approvalOf(
  from: RunState | null,
  to: RunState,
): LiveApproval | null {
  if (to === 'awaiting_approval') return 'pending';
  if (to === 'rejected') return 'rejected';
  if (from === 'awaiting_approval') return 'approved';
  return null;
}

export type RunTelemetryContext = {
  accountId: string | null;
  agentId: string;
  runId: string;
  source: AgentRunSource;
  originAgentId?: string | null;
  /** ISO instant the run was created. */
  startedAt?: string;
};

export type RunFinish = {
  state: RunState;
  /** The timeline of the run; its last transition is reported as the final step. */
  transitions: RunTransition[];
  durationMs: number;
  iterations: number | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  block?: { stage: GuardrailStage; category: GuardrailCategory };
};

/**
 * Emits the telemetry of ONE run (spec 026). Terminal states are reported only
 * by `finish`, once, with the block details when there are any, so a final state
 * is never duplicated nor lost. Every method is safe to call: it never throws.
 */
export class RunTelemetry {
  private readonly startedAt: string;

  constructor(
    private readonly telemetry: TelemetryService | undefined,
    private readonly context: RunTelemetryContext,
  ) {
    this.startedAt = context.startedAt ?? new Date().toISOString();
  }

  private base() {
    return {
      runId: this.context.runId,
      source: this.context.source,
      originAgentId: this.context.originAgentId ?? null,
      startedAt: this.startedAt,
    };
  }

  started(): void {
    this.emit(() => ({ type: 'run.started' as const, ...this.base() }));
  }

  /** A transition of the loop; terminal ones are left to `finish`. */
  transition(transition: RunTransition): void {
    if (isTerminalRunState(transition.to)) return;
    this.emit(() => this.stateBody(transition, null));
  }

  finish(done: RunFinish): void {
    const last = done.transitions[done.transitions.length - 1];
    const transition: RunTransition =
      last && last.to === done.state
        ? last
        : {
            from: last?.to ?? null,
            to: done.state,
            reason: '',
            at: new Date().toISOString(),
            iteration: null,
          };
    this.emit(() => this.stateBody(transition, done.block ?? null));
    this.emit(() => ({
      type: 'run.finished' as const,
      ...this.base(),
      state: done.state,
      durationMs: done.durationMs,
      inputTokens: done.inputTokens ?? null,
      outputTokens: done.outputTokens ?? null,
      iterations: done.iterations,
    }));
  }

  private stateBody(
    transition: RunTransition,
    block: { stage: GuardrailStage; category: GuardrailCategory } | null,
  ) {
    return {
      type: 'run.state' as const,
      ...this.base(),
      state: transition.to,
      previousState: transition.from,
      reason: clipTelemetryText(transition.reason),
      action: describeAction(transition.action),
      observation: clipTelemetryText(transition.observation),
      iteration: transition.iteration,
      approval: approvalOf(transition.from, transition.to),
      blocked: block,
    };
  }

  private emit(
    build: () => Parameters<TelemetryService['publishAgent']>[2],
  ): void {
    if (!this.telemetry) return;
    try {
      this.telemetry.publishAgent(
        this.context.accountId,
        this.context.agentId,
        build(),
      );
    } catch {
      // Telemetry never affects a run (CA16).
    }
  }
}
