import type { LiveRunState } from "@/lib/api/telemetry";
import { isTerminal, type RunLive } from "@/lib/live-agents";

/**
 * The speech bubble over a robot (spec 028), pure: what the current step of the
 * run says. It only uses the short `reason` and `action` the loop already
 * publishes (the API masks secrets and truncates them, spec 026), never the
 * run's input or output, and clips them again here for the bubble.
 */

export const BUBBLE_MAX_CHARS = 72;

export type Bubble = {
  /** The action of the step ("calling web_search…"), or what the state says. */
  primary: string;
  /** The reason behind it, when there is one. */
  secondary: string | null;
  /** `live` while the run is in progress, `final` once it ended (shown dimmed). */
  tone: "live" | "final";
};

/** Collapses whitespace and control characters and cuts the text at `max` with an ellipsis. */
export function clip(text: string, max = BUBBLE_MAX_CHARS): string {
  let flat = "";
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    flat += code < 32 || code === 127 ? " " : ch;
  }
  const trimmed = flat.replace(/\s+/g, " ").trim();
  const chars = [...trimmed];
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : trimmed;
}

const clean = (text: string | null | undefined): string | null => {
  if (!text) return null;
  const value = clip(text);
  return value.length > 0 ? value : null;
};

/** What the bubble says when the step has no text of its own. */
const FALLBACK: Partial<Record<LiveRunState, string>> = {
  starting: "Starting…",
  planning: "Planning the next steps…",
  perceiving: "Reading the input…",
  reasoning: "Thinking…",
  acting: "Working…",
  observing: "Checking the result…",
  iterating: "Trying again…",
  awaiting_approval: "Waiting for approval",
};

const OUTCOME: Partial<Record<LiveRunState, string>> = {
  achieved: "Goal achieved",
  exhausted: "Ran out of budget",
  failed: "The run failed",
  rejected: "Approval rejected",
  blocked: "Blocked by a guardrail",
};

/**
 * The bubble of a robot: none when there is no run or the agent is inactive
 * (idle and asleep robots stay quiet and an old bubble fades away). A finished
 * run keeps a short outcome until the next run starts.
 */
export function bubbleOf(
  run: Pick<
    RunLive,
    "state" | "reason" | "action" | "blocked" | "approval"
  > | null,
  status: "active" | "inactive",
): Bubble | null {
  if (!run) return null;
  if (isTerminal(run.state)) {
    if (status === "inactive") return null;
    const base = OUTCOME[run.state];
    if (!base) return null;
    const category =
      run.state === "blocked" ? clean(run.blocked?.category) : null;
    return {
      primary: category ? `${base} (${category})` : base,
      secondary: null,
      tone: "final",
    };
  }
  const action = clean(run.action);
  const reason = clean(run.reason);
  const fallback = FALLBACK[run.state] ?? null;
  if (run.state === "awaiting_approval") {
    return {
      primary: "Waiting for approval",
      secondary: action ?? reason,
      tone: "live",
    };
  }
  const primary = action ?? reason ?? fallback;
  if (!primary) return null;
  return {
    primary,
    secondary: action && reason ? reason : null,
    tone: "live",
  };
}

/** Same words and tone: the engine only touches the element when this is false. */
export const sameBubble = (a: Bubble | null, b: Bubble | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.primary === b.primary &&
    a.secondary === b.secondary &&
    a.tone === b.tone);
