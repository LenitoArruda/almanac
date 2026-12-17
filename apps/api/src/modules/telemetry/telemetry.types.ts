import type { RunState } from '../agents/agent-loop.js';
import type { AgentStatus, AgentTrigger } from '../agents/agent.types.js';
import type { AgentRunSource } from '../agents/agent-runs.repository.js';
import type {
  GuardrailCategory,
  GuardrailStage,
} from '../agents/guardrails.js';

/**
 * Live telemetry contract (spec 026). It is the base the 3D office (specs
 * 027-029) consumes, so the shapes below are stable: only add optional fields.
 *
 * Transport: one WebSocket at `/telemetry`, authenticated by the session
 * cookie. Messages are JSON `{ "event": string, "data": unknown }`.
 *
 *   client -> server  `subscribe`   { channel: 'account' } | { channel: 'agent', agentId }
 *                     `unsubscribe` same payload
 *   server -> client  `subscribed`  { channel, agentId?, seq }       (ack of subscribe)
 *                     `unsubscribed` same payload
 *                     `refused`     { channel, agentId?, reason }    (subscription refused)
 *                     `telemetry`   { channel: 'agent' | 'account', data: TelemetryEvent }
 *                                   (`seq` counts per channel; the account channel has its own)
 */

/** Agent status as the console shows it (`draft` is "inactive"). */
export type LiveAgentStatus = 'active' | 'inactive';

export function liveStatusOf(status: AgentStatus): LiveAgentStatus {
  return status === 'active' ? 'active' : 'inactive';
}

/** The target of an enabled "Agent" trigger (spec 005), or null. */
export function chainTargetOf(trigger: AgentTrigger | null): string | null {
  const chain = trigger?.agent;
  return chain?.enabled ? chain.agentId : null;
}

/** `starting`: the run is recorded but the loop has not reported a state yet. */
export type LiveRunState = RunState | 'starting';

export const TERMINAL_RUN_STATES: readonly RunState[] = [
  'achieved',
  'exhausted',
  'failed',
  'rejected',
  'blocked',
];

export function isTerminalRunState(state: LiveRunState): boolean {
  return (TERMINAL_RUN_STATES as readonly string[]).includes(state);
}

/** Set on state events that stem from the approval gate (spec 015). */
export type LiveApproval = 'pending' | 'approved' | 'rejected';

/** The step a run is in. Long text is truncated; the full text is in the Run history. */
export type LiveRunView = {
  runId: string;
  source: AgentRunSource;
  /** The agent that triggered this run, when `source` is `agent`. */
  originAgentId: string | null;
  state: LiveRunState;
  reason: string | null;
  /** Tool and arguments of the step, compact and truncated. */
  action: string | null;
  observation: string | null;
  iteration: number | null;
  approval: LiveApproval | null;
  /** Set only for `blocked`: where and why, never the content (CA6). */
  blocked: { stage: GuardrailStage; category: GuardrailCategory } | null;
  startedAt: string;
  updatedAt: string;
};

type EventBase = {
  /** Strictly increasing per channel key (agent id, or the account); use it to order and de-duplicate. */
  seq: number;
  /** ISO instant the event was emitted. */
  at: string;
  agentId: string;
};

type RunEventBase = EventBase & {
  runId: string;
  source: AgentRunSource;
  originAgentId: string | null;
  /** ISO instant the run was created; lets a late subscriber order concurrent runs. */
  startedAt: string;
};

export type RunStartedEvent = RunEventBase & { type: 'run.started' };

export type RunStateEvent = RunEventBase & {
  type: 'run.state';
  state: RunState;
  previousState: RunState | null;
  reason: string | null;
  action: string | null;
  observation: string | null;
  iteration: number | null;
  approval: LiveApproval | null;
  blocked: LiveRunView['blocked'];
};

export type RunFinishedEvent = RunEventBase & {
  type: 'run.finished';
  /** Final state: achieved, exhausted, failed, rejected or blocked. */
  state: RunState;
  durationMs: number;
  inputTokens: number | null;
  outputTokens: number | null;
  iterations: number | null;
};

export type AgentCreatedEvent = EventBase & {
  type: 'agent.created';
  name: string;
  status: LiveAgentStatus;
  /** The agent its enabled "Agent" trigger runs next (spec 029); null when none. */
  chainTargetId?: string | null;
};
export type AgentUpdatedEvent = EventBase & {
  type: 'agent.updated';
  name: string;
  status: LiveAgentStatus;
  /** Same as in `agent.created`; how the chain lines follow a trigger change live. */
  chainTargetId?: string | null;
};
export type AgentRemovedEvent = EventBase & { type: 'agent.removed' };

/** Why a chained trigger did not start the target (spec 029). Never the content. */
export type ChainRefusalReason =
  | 'target_inactive'
  | 'depth_limit'
  | 'input_too_large'
  | 'capacity'
  | 'guardrail';

/**
 * An "Agent" trigger fired at the end of a successful run (spec 029). It is
 * published on the channel of the ORIGIN agent (`agentId`): subscribers of that
 * agent hear it, and it carries ids and an outcome only, never input or output.
 * `accepted`: the target run follows (its own `run.started` has this agent as
 * `originAgentId`). `refused`: no run is started on the target for that reason,
 * except `guardrail`, where the target records a blocked run (spec 018).
 */
export type ChainTriggeredEvent = EventBase & {
  type: 'chain.triggered';
  targetAgentId: string;
  outcome: 'accepted' | 'refused';
  reason: ChainRefusalReason | null;
  /** Depth of the chain the target run would have (the origin's depth + 1). */
  depth: number;
};

export type TelemetryEvent =
  | RunStartedEvent
  | RunStateEvent
  | RunFinishedEvent
  | AgentCreatedEvent
  | AgentUpdatedEvent
  | AgentRemovedEvent
  | ChainTriggeredEvent;

export type TelemetryChannel = 'agent' | 'account';

/** What `TelemetryService` hands to listeners: the event plus who may see it. */
export type PublishedTelemetry = {
  channel: TelemetryChannel;
  accountId: string;
  event: TelemetryEvent;
};

/** Body of an event before the service stamps `seq`, `at` and `agentId`. */
export type DistributiveOmit<T, K extends keyof T> = T extends unknown
  ? Omit<T, K>
  : never;
export type TelemetryEventBody = DistributiveOmit<
  TelemetryEvent,
  'seq' | 'at' | 'agentId'
>;

/** `GET /telemetry/agents`: the current state of every agent of the account. */
export type LiveAgentSnapshot = {
  id: string;
  name: string;
  status: LiveAgentStatus;
  /** The agent its enabled "Agent" trigger runs next (spec 029), so chain lines exist on load. */
  chainTargetId?: string | null;
  /** Events of this agent with `seq` at or below it are already reflected here. */
  seq: number;
  /** Runs `running` or `awaiting_approval`, most recent first (at most 10). */
  activeRuns: LiveRunView[];
  /** Total of active runs (may exceed the list). */
  activeRunCount: number;
  /** The most recent run, active or not; keeps the final state visible (CA7). */
  lastRun: LiveRunView | null;
};

export type LiveSnapshot = {
  /** Taken before the state was read: apply events with `at` at or after it on top. */
  serverTime: string;
  /** Same meaning as `seq`, for the account channel (creation and removal). */
  accountSeq: number;
  agents: LiveAgentSnapshot[];
};

/** Close codes the server uses (4000-4999 is the application range). */
export const CLOSE_SESSION_ENDED = 4401;
export const CLOSE_LIMIT = 4429;
export const CLOSE_SLOW_CLIENT = 4408;
export const CLOSE_SHUTDOWN = 1001;
