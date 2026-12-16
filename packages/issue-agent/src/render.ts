import { MARKER } from "./constants.js";
import { neutralizeUntrusted, redactSecrets, truncate } from "./redact.js";
import type { Changeset, FailureCode, Origin } from "./types.js";

/** Closing keywords followed by a reference would close another issue when the PR merges. */
function defuseClosingKeywords(text: string): string {
  return text.replace(
    /\b(close[sd]?|fix(?:e[sd])?|resolve[sd]?)(\s*:?\s*)(#\d+|[\w.-]+\/[\w.-]+#\d+|https?:\/\/\S+)/gi,
    (_match, keyword: string, gap: string, ref: string) =>
      `${keyword}${gap}\u200b${ref}`,
  );
}

/** Model-written or issue-derived text: no secrets, no pings, no HTML, no stray closing keywords. */
export function sanitizeUntrusted(
  text: string,
  maxChars: number,
  knownSecrets: readonly string[] = [],
): string {
  return defuseClosingKeywords(
    neutralizeUntrusted(redactSecrets(truncate(text, maxChars), knownSecrets)),
  );
}

function plainInline(text: string): string {
  return neutralizeUntrusted(text.replace(/[`\r\n]/g, " ").trim());
}

export function originLine(origin: Origin): string | null {
  if (origin.kind === "human") return null;
  return `Origin: this issue was created by the agent "${plainInline(origin.agentName)}" (${plainInline(origin.agentId)}) with the \`github.create_issue\` tool.`;
}

const ACTION_LABEL = {
  create: "created",
  replace: "updated",
  delete: "deleted",
};

export interface PrBodyInput {
  issueNumber: number;
  summary: string;
  changeset: Changeset;
  origin: Origin;
  knownSecrets?: readonly string[];
}

/** PR description: links the issue (fixes it on merge), summarizes it and states what was not run (CA4). */
export function renderPrBody(input: PrBodyInput): string {
  const lines: string[] = [
    `Closes #${input.issueNumber}`,
    "",
    "## Summary",
    "",
    sanitizeUntrusted(input.summary, 3_000, input.knownSecrets),
    "",
    "## Changes",
    "",
    ...input.changeset.files.map(
      (file) =>
        `- \`${file.path}\` (${ACTION_LABEL[file.action]}, +${file.added} -${file.removed})`,
    ),
    "",
  ];
  const origin = originLine(input.origin);
  if (origin) lines.push("## Origin", "", origin, "");
  lines.push(
    "## Not verified by the agent",
    "",
    "This pull request was written by an automated agent (an OpenAI model called through the OpenAI CLI) from the text of the issue and a few files of the repository. The agent did **not** run any check: lint, type check, unit tests, build, E2E tests and evals were not executed by it, and it did not try the change in a browser or against a database. The code review and QA workflows run on this pull request; a person must review it before it is merged. The agent never merges.",
  );
  return `${lines.join("\n")}\n`;
}

export function renderPrComment(prNumber: number, origin: Origin): string {
  const lines = [
    MARKER,
    `The agent opened #${prNumber} for this issue. It was written by an automated agent from the text of the issue: review it before merging.`,
  ];
  const line = originLine(origin);
  if (line) lines.push("", line);
  return `${lines.join("\n")}\n`;
}

const RERUN_HINT =
  "To run the agent again on this issue, use Actions > Issue agent > Run workflow and enter the issue number (requires write access).";

export interface DeclineCommentInput {
  reason: string;
  questions: readonly string[];
  origin: Origin;
  knownSecrets?: readonly string[];
}

/** The agent did not implement the issue (CA5/CA6): reason and the questions that would unblock it. */
export function renderDeclineComment(input: DeclineCommentInput): string {
  const lines = [
    MARKER,
    "The agent did not implement this issue, and no pull request was opened.",
    "",
    `**Why:** ${sanitizeUntrusted(input.reason, 1_000, input.knownSecrets)}`,
  ];
  if (input.questions.length > 0) {
    lines.push("", "**What would help:**");
    for (const question of input.questions)
      lines.push(`- ${sanitizeUntrusted(question, 300, input.knownSecrets)}`);
  }
  const origin = originLine(input.origin);
  if (origin) lines.push("", origin);
  lines.push("", RERUN_HINT);
  return `${lines.join("\n")}\n`;
}

export function renderLimitComment(openPrs: number, origin: Origin): string {
  const lines = [
    MARKER,
    `The agent is at its limit (${openPrs} open pull requests from the agent), so it did not start on this issue and no pull request was opened.`,
  ];
  const line = originLine(origin);
  if (line) lines.push("", line);
  lines.push(
    "",
    `Merge or close some of them, then run it again. ${RERUN_HINT}`,
  );
  return `${lines.join("\n")}\n`;
}

const FAILURE_TEXT: Record<FailureCode | "propose_failed", string> = {
  model_call_failed: "the call to the OpenAI model failed.",
  invalid_model_response:
    "the model answered in a format the agent could not use.",
  timeout: "the model call took too long.",
  internal_error: "the agent hit an unexpected error.",
  propose_failed: "the agent could not run the model step.",
};

/** Short, fixed text: no internal details (CA11). The run is also marked as failed in GitHub. */
export function renderFailureComment(
  code: FailureCode | "propose_failed",
  runUrl: string | undefined,
  origin: Origin,
): string {
  const lines = [
    MARKER,
    `The agent could not finish this issue: ${FAILURE_TEXT[code]} No pull request was opened.`,
  ];
  const line = originLine(origin);
  if (line) lines.push("", line);
  if (runUrl) lines.push("", `Run: ${runUrl}`);
  lines.push("", RERUN_HINT);
  return `${lines.join("\n")}\n`;
}
