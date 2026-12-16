/** The ten QA dimensions of spec 023 (section 3), in display order. */
export const DIMENSION_IDS = [
  "code",
  "patterns",
  "functionality",
  "guidelines",
  "security",
  "conventions",
  "operation",
  "unit",
  "integration",
  "e2e",
] as const;

export type DimensionId = (typeof DIMENSION_IDS)[number];

export const DIMENSION_LABELS: Record<DimensionId, string> = {
  code: "Code quality",
  patterns: "Patterns",
  functionality: "Functionality",
  guidelines: "Project guidelines",
  security: "Security",
  conventions: "Conventions",
  operation: "Operation (lint, types, build, evals)",
  unit: "Unit tests",
  integration: "Integration tests",
  e2e: "E2E tests",
};

/** Dimensions whose state comes from executed commands, never from the model. */
export const COMMAND_DIMENSIONS = [
  "operation",
  "unit",
  "integration",
  "e2e",
] as const;

export type DimensionState =
  "approved" | "with_remarks" | "failed" | "not_applicable" | "not_evaluated";

export const DIMENSION_STATES: readonly DimensionState[] = [
  "approved",
  "with_remarks",
  "failed",
  "not_applicable",
  "not_evaluated",
];

export const STATE_LABELS: Record<DimensionState, string> = {
  approved: "Approved",
  with_remarks: "With remarks",
  failed: "Failed",
  not_applicable: "Not applicable",
  not_evaluated: "Not evaluated",
};

export type Severity = "critical" | "major" | "minor" | "info";

export const SEVERITIES: readonly Severity[] = [
  "critical",
  "major",
  "minor",
  "info",
];

export interface Finding {
  severity: Severity;
  text: string;
  /** Project rule the finding cites, for example "RULES.md section 6". */
  rule?: string;
  file?: string;
}

export interface DimensionResult {
  id: DimensionId;
  state: DimensionState;
  /** One line: why the dimension is in this state. */
  summary: string;
  findings: Finding[];
}

export type Verdict = "Pass" | "Pass with remarks" | "Fail";

/** Identifiers of the commands the QA runs (see run-checks.ts). */
export const CHECK_IDS = [
  "install",
  "lint",
  "types",
  "unit",
  "build",
  "e2e",
  "evals",
  "integration",
] as const;

export type CheckId = (typeof CHECK_IDS)[number];

export type CheckStatus = "passed" | "failed" | "timed_out" | "not_run";

export interface CheckResult {
  id: CheckId;
  command: string;
  status: CheckStatus;
  exitCode: number | null;
  durationMs: number;
  /** Why the command did not run, or how it ended. */
  reason?: string;
  /** Truncated and redacted tail of the combined output. */
  outputTail: string;
}

export interface PullRequestInfo {
  number: number;
  title: string;
  body: string;
  draft: boolean;
  state: string;
  headSha: string;
  headRepo: string | null;
  baseRepo: string;
  baseRef: string;
  author: string;
}

export interface ChangedFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  /** Unified diff of the file; GitHub omits it for binary or very large files. */
  patch?: string;
}

export interface CommitInfo {
  sha: string;
  message: string;
}

export interface IssueInfo {
  number: number;
  title: string;
  body: string;
}
