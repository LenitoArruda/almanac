import { ApiError } from "@/lib/api/client";
import type { AgentRun } from "@/lib/api/types";

const STAGE_LABELS: Record<string, string> = {
  input: "Input guardrail",
  output: "Output guardrail",
};

const CATEGORY_LABELS: Record<string, string> = {
  credentials: "Credentials",
  prompt_injection: "Prompt injection",
  agent_instructions: "Agent instructions",
  instruction_leak: "Instructions leak",
  agent_rule: "Agent rule",
};

const INPUT_EXPLANATION =
  "Nothing was sent to the model and the content was not stored.";
const OUTPUT_EXPLANATION =
  "The response was not delivered, stored as an answer or passed to another agent.";

/**
 * What a blocked run shows in the history (spec 018): where and why it was
 * blocked, never the content. Unknown values fall back to a neutral label.
 */
export function describeBlock(
  run: Pick<AgentRun, "blockedStage" | "blockedCategory">,
): { stage: string; category: string; explanation: string } {
  const stage = run.blockedStage ?? null;
  return {
    stage: (stage && STAGE_LABELS[stage]) || "Guardrail",
    category:
      (run.blockedCategory && CATEGORY_LABELS[run.blockedCategory]) ||
      "Not specified",
    explanation: stage === "output" ? OUTPUT_EXPLANATION : INPUT_EXPLANATION,
  };
}

/**
 * Message for the `422` of a run a guardrail blocked. The API's text is already
 * generic (no rule, excerpt or pattern), so it is shown as it is. Returns null
 * for any other error.
 */
export function describeGuardrailError(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.status !== 422) return null;
  return (
    error.serverMessage ?? "The request was blocked by the platform guardrails."
  );
}
