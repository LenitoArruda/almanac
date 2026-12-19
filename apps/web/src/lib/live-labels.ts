import type { LiveRunSource, LiveRunState } from "@/lib/api/telemetry";
import type { BadgeTone } from "@/components/ui/badge";
import { isTerminal, type RunLive } from "@/lib/live-agents";

export const STATE_LABEL: Record<LiveRunState, string> = {
  starting: "Starting",
  planning: "Planning",
  awaiting_approval: "Awaiting approval",
  rejected: "Rejected",
  perceiving: "Perceiving",
  reasoning: "Reasoning",
  acting: "Acting",
  observing: "Observing",
  iterating: "Iterating",
  achieved: "Achieved",
  exhausted: "Exhausted",
  failed: "Failed",
  blocked: "Blocked",
};

export const SOURCE_LABEL: Record<LiveRunSource, string> = {
  manual: "Manual",
  webhook: "Webhook",
  cron: "Schedule",
  agent: "Another agent",
  chat: "Chat",
};

export function stateTone(state: LiveRunState | null): BadgeTone {
  if (state === null) return "neutral";
  if (state === "achieved") return "ok";
  if (state === "awaiting_approval") return "warn";
  if (isTerminal(state)) return "fail";
  return "info";
}

/**
 * The coarse phase screen readers hear about: it changes when a run starts,
 * waits for approval or ends, not on every step (CA17).
 */
export function phaseOf(run: RunLive | null): string {
  if (!run) return "idle";
  if (run.state === "awaiting_approval") return "waiting for approval";
  if (!isTerminal(run.state)) return "running";
  return STATE_LABEL[run.state].toLowerCase();
}

/** One line for the last step: reason and action, plus the block details. */
export function stepText(run: RunLive): string {
  const parts: string[] = [];
  if (run.blocked) {
    parts.push(`blocked at ${run.blocked.stage} (${run.blocked.category})`);
  } else if (run.reason) {
    parts.push(run.reason);
  }
  if (run.action) parts.push(run.action);
  return parts.join(" · ");
}
