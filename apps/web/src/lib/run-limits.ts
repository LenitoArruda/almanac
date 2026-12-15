import { ApiError } from "@/lib/api/client";
import type { AgentRun } from "@/lib/api/types";

const numberFormat = new Intl.NumberFormat("en-US");

/**
 * Tokens of a run for the history, or null for runs from before the limits
 * existed (nothing was recorded).
 */
export function describeTokens(
  run: Pick<AgentRun, "inputTokens" | "outputTokens" | "tokensEstimated">,
): { label: string; title: string } | null {
  const input = run.inputTokens;
  const output = run.outputTokens;
  if (input == null || output == null) return null;
  const estimated = run.tokensEstimated === true;
  return {
    label: `${numberFormat.format(input + output)} tokens${estimated ? " (est.)" : ""}`,
    title: `Input ${numberFormat.format(input)} · Output ${numberFormat.format(output)}${
      estimated
        ? ". Estimated: the model provider did not report the exact count."
        : ""
    }`,
  };
}

const LIMIT_MESSAGES: Record<string, string> = {
  "token budget reached":
    "Stopped: the run reached its token budget before the objective was achieved.",
  "time limit reached":
    "Stopped: the run reached its maximum execution time before the objective was achieved.",
  "iteration limit reached":
    "Stopped: the run reached its iteration limit before the objective was achieved.",
};

/** A readable reason for a run that ended `exhausted`; other errors are shown as they are. */
export function describeRunError(error: string | null): string {
  if (!error) return "The run failed.";
  return LIMIT_MESSAGES[error] ?? error;
}

/**
 * Message for the errors the run limits answer with (spec 017): 400 for an
 * input that is too long, 413 for a payload that is too large, 429 for too many
 * runs. Returns null for any other error. Never includes server internals.
 */
export function describeLimitError(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 429) {
    return "Too many runs right now. Wait a moment and try again.";
  }
  if (error.status === 413) {
    return "The payload is too large. Send a smaller one.";
  }
  if (error.status === 400) {
    const fields = Object.keys(error.fieldErrors);
    if (fields.some((field) => field.startsWith("history"))) {
      return "The conversation is too long. Start a new conversation or send a shorter message.";
    }
    if (error.fieldErrors.input) {
      return "The message is too long. Shorten it and try again.";
    }
  }
  return null;
}
