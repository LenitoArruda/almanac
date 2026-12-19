import {
  fenceBlock,
  neutralizeLog,
  neutralizeUntrusted,
  truncateHead,
  truncateTail,
} from "./redact.js";
import {
  DIMENSION_LABELS,
  STATE_LABELS,
  type CheckResult,
  type DimensionResult,
  type Finding,
  type Verdict,
} from "./types.js";

/** Hidden marker that identifies the single QA comment of a PR (spec 023 CA9). */
export const MARKER = "<!-- almanac-pr-qa -->";
/** GitHub rejects comments over 65536 characters; stay below with some margin. */
export const COMMENT_MAX_CHARS = 60000;

export interface QaCommentInput {
  verdict: Verdict;
  dimensions: DimensionResult[];
  checks: CheckResult[];
  overview?: string;
  notVerified?: string[];
  commitSha: string;
  now: Date;
  runUrl?: string;
}

const NOT_VERIFIED_FIXED = [
  "Human code review: a Pass here does not replace it.",
  "Manual QA in a browser (web console) and dynamic security scanning.",
  "Behavior that no existing test covers (there is no integration suite).",
];

const STATE_ICON: Record<string, string> = {
  approved: "PASS",
  with_remarks: "REMARKS",
  failed: "FAIL",
  not_applicable: "N/A",
  not_evaluated: "NOT EVALUATED",
};

function oneLine(text: string, max: number): string {
  return neutralizeUntrusted(
    truncateHead(text.replace(/\s+/g, " ").trim(), max),
  ).replace(/\|/g, "\\|");
}

function header(
  title: string,
  commitSha: string,
  now: Date,
  runUrl?: string,
): string[] {
  const run = runUrl ? ` · [workflow run](${runUrl})` : "";
  return [
    MARKER,
    `## ${title}`,
    "",
    `> Evaluated commit \`${commitSha.slice(0, 12)}\` at ${now.toISOString()}${run}`,
    "",
  ];
}

function renderFinding(finding: Finding): string {
  const rule = finding.rule ? ` _(${oneLine(finding.rule, 120)})_` : "";
  const file = finding.file ? ` \`${finding.file.replace(/`/g, "")}\`` : "";
  return `- **${finding.severity}**${file}: ${oneLine(finding.text, 400)}${rule}`;
}

function checksTable(checks: CheckResult[]): string[] {
  if (checks.length === 0) return ["_No command was executed._", ""];
  const rows = checks.map((check) => {
    const result =
      check.status === "passed"
        ? "passed"
        : check.status === "failed"
          ? `failed (exit ${check.exitCode ?? "?"})`
          : check.status === "timed_out"
            ? "timed out"
            : `not run${check.reason ? `: ${oneLine(check.reason, 120)}` : ""}`;
    return `| \`${check.command}\` | ${result} | ${(check.durationMs / 1000).toFixed(1)}s |`;
  });
  return [
    "| Command | Result | Duration |",
    "| --- | --- | --- |",
    ...rows,
    "",
  ];
}

interface Budget {
  logChars: number;
  findingsPerDimension: number;
}

const BUDGETS: Budget[] = [
  { logChars: 4000, findingsPerDimension: 15 },
  { logChars: 1000, findingsPerDimension: 10 },
  { logChars: 0, findingsPerDimension: 5 },
  { logChars: 0, findingsPerDimension: 2 },
  { logChars: 0, findingsPerDimension: 0 },
];

function renderWithBudget(input: QaCommentInput, budget: Budget): string {
  const lines = header(
    `QA verdict: ${input.verdict}`,
    input.commitSha,
    input.now,
    input.runUrl,
  );
  lines.push(`**Verdict: ${input.verdict}**`, "");
  if (input.overview) lines.push(oneLine(input.overview, 1000), "");

  lines.push("| Dimension | State | Summary |", "| --- | --- | --- |");
  for (const dimension of input.dimensions) {
    const label = DIMENSION_LABELS[dimension.id];
    lines.push(
      `| ${label} | ${STATE_ICON[dimension.state]} (${STATE_LABELS[dimension.state]}) | ${oneLine(dimension.summary, 220)} |`,
    );
  }
  lines.push("");

  const withFindings = input.dimensions.filter(
    (dimension) => dimension.findings.length > 0,
  );
  if (withFindings.length > 0 && budget.findingsPerDimension > 0) {
    lines.push("### Findings", "");
    for (const dimension of withFindings) {
      lines.push(
        `**${DIMENSION_LABELS[dimension.id]}** (${STATE_LABELS[dimension.state]})`,
        "",
      );
      for (const finding of dimension.findings.slice(
        0,
        budget.findingsPerDimension,
      )) {
        lines.push(renderFinding(finding));
      }
      const omitted = dimension.findings.length - budget.findingsPerDimension;
      if (omitted > 0)
        lines.push(
          `- _${omitted} more finding(s) omitted to fit the comment size limit._`,
        );
      lines.push("");
    }
  } else if (withFindings.length > 0) {
    lines.push(
      "_Findings were omitted to fit the comment size limit; see the workflow run._",
      "",
    );
  }

  lines.push("### Command evidence", "", ...checksTable(input.checks));
  if (budget.logChars > 0) {
    for (const check of input.checks.filter(
      (c) => c.status === "failed" || c.status === "timed_out",
    )) {
      const tail = neutralizeLog(
        truncateTail(check.outputTail, budget.logChars),
      );
      lines.push(
        `<details><summary>Output of <code>${check.command}</code> (tail)</summary>`,
        "",
        fenceBlock(tail),
        "",
        "</details>",
        "",
      );
    }
  }

  lines.push("### Not verified", "");
  const notVerified = [
    ...NOT_VERIFIED_FIXED,
    ...(input.notVerified ?? []).map((t) => oneLine(t, 300)),
  ];
  for (const item of notVerified) lines.push(`- ${item}`);
  lines.push("");
  return lines.join("\n");
}

/** Renders the QA comment, degrading logs then findings until it fits (verdict and table stay). */
export function renderQaComment(
  input: QaCommentInput,
  maxChars = COMMENT_MAX_CHARS,
): string {
  for (const budget of BUDGETS) {
    const body = renderWithBudget(input, budget);
    if (body.length <= maxChars) return body;
  }
  const last = renderWithBudget(input, BUDGETS[BUDGETS.length - 1] as Budget);
  const note = "\n\n_Comment truncated to fit the size limit._";
  return last.slice(0, Math.max(0, maxChars - note.length)) + note;
}

/** CA1: short notice for PRs from forks. */
export function renderForkNotice(commitSha: string, now: Date): string {
  return [
    ...header("QA not run", commitSha, now),
    "This pull request comes from a fork, so the QA agent did not run: the QA executes the PR code in CI and needs repository secrets, which are never exposed to forks.",
    "",
    "A maintainer can review the change and push it to a branch of this repository to get the QA.",
    "",
  ].join("\n");
}

export interface FailureNoticeInput {
  reason: string;
  commitSha: string;
  now: Date;
  runUrl?: string;
  checks?: CheckResult[];
}

/** CA13: the QA did not finish; no verdict, only what was evaluated until then. */
export function renderFailureNotice(input: FailureNoticeInput): string {
  const lines = header(
    "QA not completed",
    input.commitSha,
    input.now,
    input.runUrl,
  );
  lines.push(
    "**No verdict was produced.** The QA could not be completed, so this result must not be read as an approval.",
    "",
    `Reason: ${oneLine(input.reason, 300)}`,
    "",
  );
  if (input.checks && input.checks.length > 0) {
    lines.push(
      "Evaluated before the failure:",
      "",
      ...checksTable(input.checks),
    );
  } else {
    lines.push("Nothing was evaluated before the failure.", "");
  }
  return lines.join("\n");
}
