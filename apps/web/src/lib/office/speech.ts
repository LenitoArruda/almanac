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

/** The thought bubble is small: a short phrase, never a paragraph. */
export const THOUGHT_MAX_CHARS = 32;

const clean = (
  text: string | null | undefined,
  max = BUBBLE_MAX_CHARS,
): string | null => {
  if (!text) return null;
  const value = clip(text, max);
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

/**
 * The thought bubble of a person: a few words on what the step of a run is doing
 * ("web_search…", "Thinking…"), shown only while a run is in progress. A finished
 * run, an inactive agent and an idle one stay quiet (the outcome is in the detail
 * panel and the run history). The text is short on purpose: a small bubble.
 */
export function bubbleOf(
  run: Pick<
    RunLive,
    "state" | "reason" | "action" | "blocked" | "approval"
  > | null,
  status: "active" | "inactive",
): Bubble | null {
  if (!run || status === "inactive" || isTerminal(run.state)) return null;
  if (run.state === "awaiting_approval") {
    return { primary: "Waiting for approval", secondary: null, tone: "live" };
  }
  const primary =
    clean(run.action, THOUGHT_MAX_CHARS) ??
    clean(run.reason, THOUGHT_MAX_CHARS) ??
    FALLBACK[run.state] ??
    null;
  if (!primary) return null;
  return { primary, secondary: null, tone: "live" };
}

/** Same words and tone: the engine only touches the element when this is false. */
export const sameBubble = (a: Bubble | null, b: Bubble | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.primary === b.primary &&
    a.secondary === b.secondary &&
    a.tone === b.tone);
