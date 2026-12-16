import { fenceBlock, neutralizeUntrusted, truncateHead } from "../redact.js";
import type { ReviewPlan } from "./findings.js";
import { EXCLUSION_LABELS, type ReviewScope } from "./scope.js";
import {
  FAILURE_MARKER,
  INLINE_MARKER_PREFIX,
  REVIEW_MARKER,
  SEVERITY_LABELS,
  type ReviewFinding,
  type ReviewVerdict,
} from "./types.js";

/** GitHub accepts 65,536 characters in a review body; leave room for the closing lines. */
export const REVIEW_BODY_MAX_CHARS = 60_000;
const INLINE_MAX_CHARS = 4_000;
const MAX_LISTED_EXCLUDED = 100;
const MAX_LISTED_OTHERS = 20;

/** Text of the model is untrusted: no pings, no HTML (could spoof the markers). */
function clean(text: string): string {
  return neutralizeUntrusted(text);
}

function inlineCode(text: string): string {
  return `\`${clean(text).replace(/`/g, "'")}\``;
}

function location(finding: ReviewFinding): string {
  if (!finding.file) return "";
  return inlineCode(
    finding.line ? `${finding.file}:${finding.line}` : finding.file,
  );
}

export function inlineMarker(index: number): string {
  return `${INLINE_MARKER_PREFIX}${index} -->`;
}

/** Body of one inline comment (CA3): severity, explanation and, when given, the fix. */
export function renderInlineComment(
  finding: ReviewFinding,
  index: number,
): string {
  const parts = [
    inlineMarker(index),
    `**${SEVERITY_LABELS[finding.severity]}** — ${clean(finding.title)}`,
    "",
    clean(finding.message),
  ];
  if (finding.suggestion) {
    parts.push("", "Suggested fix:", "", fenceBlock(finding.suggestion));
  }
  return truncateHead(parts.join("\n"), INLINE_MAX_CHARS);
}

export interface ReviewBodyInput {
  verdict: ReviewVerdict;
  summary: string;
  plan: ReviewPlan;
  scope: ReviewScope;
  commitSha: string;
  now: Date;
  runUrl?: string;
  /** Link of each inline comment, by its position in `plan.inline` (second phase of CA4). */
  inlineLinks?: ReadonlyMap<number, string>;
  /** True when the inline comments could not be posted and went to the body. */
  inlineFailed?: boolean;
}

function blockingLine(
  finding: ReviewFinding,
  link: string | undefined,
  full: boolean,
): string {
  const where = location(finding);
  const place = link
    ? `[${where || "inline comment"}](${link})`
    : where || "no line in the diff";
  const detail = full ? `: ${clean(finding.message)}` : "";
  return `- ${place} — **${clean(finding.title)}**${detail}`;
}

function coverage(scope: ReviewScope, maxListed: number): string[] {
  const additions = scope.reviewed.reduce((sum, f) => sum + f.additions, 0);
  const deletions = scope.reviewed.reduce((sum, f) => sum + f.deletions, 0);
  const lines = [
    "### Coverage",
    "",
    `Reviewed ${scope.reviewed.length} file${scope.reviewed.length === 1 ? "" : "s"} (+${additions} −${deletions}), statically, from the diff only. Tests, lint and build are not run here.`,
  ];
  if (scope.partial) {
    lines.push(
      "",
      `**Partial review: ${scope.excluded.length} file${scope.excluded.length === 1 ? " was" : "s were"} NOT reviewed.**`,
    );
    for (const file of scope.excluded.slice(0, maxListed))
      lines.push(
        `- ${inlineCode(file.filename)}: ${EXCLUSION_LABELS[file.reason]}`,
      );
    if (scope.excluded.length > maxListed)
      lines.push(`- … and ${scope.excluded.length - maxListed} more`);
  }
  return lines;
}

function build(input: ReviewBodyInput, level: 0 | 1 | 2): string {
  const { plan, verdict } = input;
  const blocking = plan.all.filter((f) => f.severity === "blocking");
  const others = plan.all.filter((f) => f.severity !== "blocking");
  const important = others.filter((f) => f.severity === "important").length;
  const suggestions = others.length - important;
  const inlineIndex = new Map<ReviewFinding, number>(
    plan.inline.map((finding, index) => [finding, index]),
  );

  const headline =
    verdict === "Rejected"
      ? `**Verdict: Rejected** — ${blocking.length} blocking issue${blocking.length === 1 ? "" : "s"} found.`
      : `**Verdict: Approved** — no blocking issues found${others.length > 0 ? `; ${others.length} non-blocking finding${others.length === 1 ? "" : "s"} below` : ""}.`;
  const lines: string[] = [
    REVIEW_MARKER,
    `## Code review: ${verdict}`,
    "",
    headline,
    "",
    `Reviewed commit \`${input.commitSha.slice(0, 7)}\` · ${input.now.toISOString().replace(/\.\d+Z$/, "Z")}${input.runUrl ? ` · [workflow run](${input.runUrl})` : ""}`,
  ];
  if (input.summary) lines.push("", clean(input.summary));

  if (blocking.length > 0) {
    lines.push("", "### Blocking issues", "");
    for (const finding of blocking) {
      const index = inlineIndex.get(finding);
      const posted = index !== undefined && !input.inlineFailed;
      lines.push(
        blockingLine(
          finding,
          index === undefined ? undefined : input.inlineLinks?.get(index),
          level < 2 && !posted,
        ),
      );
    }
  }

  if (others.length > 0) {
    lines.push("", "### Other findings", "");
    const inlineOthers = others.filter(
      (f) => inlineIndex.has(f) && !input.inlineFailed,
    ).length;
    lines.push(
      `${important} important and ${suggestions} suggestion${suggestions === 1 ? "" : "s"}${inlineOthers > 0 ? `; ${inlineOthers} posted as inline comments` : ""}.`,
    );
    if (level === 0) {
      const notInline = others.filter(
        (f) => !inlineIndex.has(f) || input.inlineFailed,
      );
      if (notInline.length > 0) {
        lines.push(
          "",
          `Not posted inline (${input.inlineFailed ? "inline comments could not be posted" : "no line in the diff or inline limit reached"}):`,
        );
        for (const finding of notInline.slice(0, MAX_LISTED_OTHERS)) {
          const where = location(finding);
          lines.push(
            `- ${SEVERITY_LABELS[finding.severity]}${where ? ` ${where}` : ""} — **${clean(finding.title)}**: ${clean(finding.message)}`,
          );
        }
        if (notInline.length > MAX_LISTED_OTHERS)
          lines.push(`- … and ${notInline.length - MAX_LISTED_OTHERS} more`);
      }
    }
  }

  lines.push(
    "",
    ...coverage(input.scope, level === 2 ? 10 : MAX_LISTED_EXCLUDED),
  );
  lines.push(
    "",
    "<sub>Verdict rule, computed by code and not by the model: **Rejected** when at least one blocking issue is found, **Approved** otherwise. An automated static review does not replace human review.</sub>",
  );
  return lines.join("\n");
}

/** Final comment of the review (CA4): shrinks progressively but keeps verdict and blockers. */
export function renderReviewBody(input: ReviewBodyInput): string {
  for (const level of [0, 1, 2] as const) {
    const body = build(input, level);
    if (body.length <= REVIEW_BODY_MAX_CHARS) return body;
  }
  return truncateHead(build(input, 2), REVIEW_BODY_MAX_CHARS);
}

export interface FailureNoticeInput {
  reason: string;
  commitSha?: string;
  now: Date;
  runUrl?: string;
}

/** CA11: the review did not finish; no verdict, nothing partial. */
export function renderFailureNotice(input: FailureNoticeInput): string {
  return [
    FAILURE_MARKER,
    "## Automated code review not completed",
    "",
    "The automated code review did **not** finish, so there is **no verdict** for this pull request. No partial review was published.",
    "",
    `Reason: ${clean(input.reason)}`,
    "",
    `${input.commitSha ? `Commit \`${input.commitSha.slice(0, 7)}\` · ` : ""}${input.now.toISOString().replace(/\.\d+Z$/, "Z")}${input.runUrl ? ` · [workflow run](${input.runUrl})` : ""}`,
    "",
    "A maintainer can re-run the workflow from the Actions tab.",
  ].join("\n");
}

/** Replaces a failure notice once a later run completed the review. */
export function renderResolvedNotice(now: Date): string {
  return [
    FAILURE_MARKER,
    "## Automated code review",
    "",
    `A previous run did not finish, but the review was completed later (${now.toISOString().replace(/\.\d+Z$/, "Z")}). See the review below.`,
  ].join("\n");
}
