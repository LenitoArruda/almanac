import { apiRequest } from "./client";

/**
 * Live telemetry contract (spec 026). Mirrors apps/api/src/modules/telemetry/telemetry.types.ts;
 * the 3D office (specs 027-029) reads the same shapes.
 */
export type LiveRunState =
  | "starting"
  | "planning"
  | "awaiting_approval"
  | "rejected"
  | "perceiving"
  | "reasoning"
  | "acting"
  | "observing"
  | "iterating"
  | "achieved"
  | "exhausted"
  | "failed"
  | "blocked";

export type LiveRunSource = "manual" | "webhook" | "cron" | "agent" | "chat";
export type LiveAgentStatus = "active" | "inactive";
export type LiveApproval = "pending" | "approved" | "rejected";

export type LiveRunView = {
  runId: string;
  source: LiveRunSource;
  originAgentId: string | null;
  state: LiveRunState;
  reason: string | null;
  action: string | null;
  observation: string | null;
  iteration: number | null;
  approval: LiveApproval | null;
  blocked: { stage: "input" | "output"; category: string } | null;
  startedAt: string;
  updatedAt: string;
};

export type LiveAgentSnapshot = {
  id: string;
  name: string;
  status: LiveAgentStatus;
  /** The agent its enabled "Agent" trigger runs next (spec 029); null or absent when none. */
  chainTargetId?: string | null;
  seq: number;
  activeRuns: LiveRunView[];
  activeRunCount: number;
  lastRun: LiveRunView | null;
};

export type LiveSnapshot = {
  serverTime: string;
  accountSeq: number;
  agents: LiveAgentSnapshot[];
};

type EventBase = { seq: number; at: string; agentId: string };
type RunEventBase = EventBase & {
  runId: string;
  source: LiveRunSource;
  originAgentId: string | null;
  startedAt: string;
};

export type TelemetryEvent =
  | (RunEventBase & { type: "run.started" })
  | (RunEventBase & {
      type: "run.state";
      state: Exclude<LiveRunState, "starting">;
      previousState: string | null;
      reason: string | null;
      action: string | null;
      observation: string | null;
      iteration: number | null;
      approval: LiveApproval | null;
      blocked: LiveRunView["blocked"];
    })
  | (RunEventBase & {
      type: "run.finished";
      state: Exclude<LiveRunState, "starting">;
      durationMs: number;
    })
  | (EventBase & {
      type: "agent.created";
      name: string;
      status: LiveAgentStatus;
      chainTargetId?: string | null;
    })
  | (EventBase & {
      type: "agent.updated";
      name: string;
      status: LiveAgentStatus;
      chainTargetId?: string | null;
    })
  | (EventBase & { type: "agent.removed" })
  | ChainTriggeredEvent;

export type ChainRefusalReason =
  | "target_inactive"
  | "depth_limit"
  | "input_too_large"
  | "capacity"
  | "guardrail";

/**
 * An "Agent" trigger fired (spec 029), published on the channel of the origin
 * agent (`agentId`). Ids and outcome only: never input or output.
 */
export type ChainTriggeredEvent = EventBase & {
  type: "chain.triggered";
  targetAgentId: string;
  outcome: "accepted" | "refused";
  reason: ChainRefusalReason | null;
  depth: number;
};

export type TelemetryChannel = "agent" | "account";

/** The current state of every agent of the account (initial state and resync). */
export const getLiveSnapshot = () =>
  apiRequest<LiveSnapshot>("GET", "/telemetry/agents");
