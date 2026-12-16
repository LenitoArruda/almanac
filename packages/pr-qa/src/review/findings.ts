import type { ReviewScope } from "./scope.js";
import {
  REVIEW_LIMITS,
  REVIEW_SEVERITIES,
  type ReviewFinding,
  type ReviewVerdict,
} from "./types.js";

export interface AnchoredFinding extends ReviewFinding {
  file: string;
  line: number;
}

export interface ReviewPlan {
  /** Findings that become inline comments (at most 30), blocking first. */
  inline: AnchoredFinding[];
  /** Everything else, shown in the body: no line in the diff, or over the inline cap. */
  inBody: ReviewFinding[];
  all: ReviewFinding[];
}

/** Spec 022 CA5: any blocking finding, wherever it ended up, is Rejected; otherwise Approved. */
export function computeReviewVerdict(
  findings: readonly ReviewFinding[],
): ReviewVerdict {
  return findings.some((finding) => finding.severity === "blocking")
    ? "Rejected"
    : "Approved";
}

function normalize(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/** Drops findings repeated on the same line with the same title or message (CA9). */
export function dedupeFindings(
  findings: readonly ReviewFinding[],
): ReviewFinding[] {
  const seen = new Map<string, ReviewFinding>();
  for (const finding of findings) {
    const key = [
      finding.file ?? "",
      finding.line ?? "",
      normalize(finding.title),
    ].join("|");
    const kept = seen.get(key);
    if (!kept) {
      seen.set(key, finding);
    } else if (
      REVIEW_SEVERITIES.indexOf(finding.severity) <
      REVIEW_SEVERITIES.indexOf(kept.severity)
    ) {
      seen.set(key, finding);
    }
  }
  return [...seen.values()];
}

/**
 * True when (file, line) is part of the reviewed diff: the only places where GitHub accepts an
 * inline comment, and where the spec allows one (CA3).
 */
export function buildAnchorIndex(scope: ReviewScope): Map<string, Set<number>> {
  return new Map(
    scope.reviewed.map((file) => [file.filename, new Set(file.validLines)]),
  );
}

export function isAnchored(
  finding: ReviewFinding,
  anchors: Map<string, Set<number>>,
): finding is AnchoredFinding {
  return (
    finding.file !== undefined &&
    finding.line !== undefined &&
    anchors.get(finding.file)?.has(finding.line) === true
  );
}

const rank = (finding: ReviewFinding): number =>
  REVIEW_SEVERITIES.indexOf(finding.severity);

/**
 * Splits the findings into inline comments and body entries. A finding that is not on a line of
 * the diff is not discarded: it goes to the body and still counts for the verdict. Blocking
 * findings take the inline slots first.
 */
export function planReview(
  findings: readonly ReviewFinding[],
  scope: ReviewScope,
  maxInline: number = REVIEW_LIMITS.maxInlineComments,
): ReviewPlan {
  const anchors = buildAnchorIndex(scope);
  const all = dedupeFindings(findings)
    .map((finding, index) => ({ finding, index }))
    .sort((a, b) => rank(a.finding) - rank(b.finding) || a.index - b.index)
    .map(({ finding }) => finding);
  const inline: AnchoredFinding[] = [];
  const inBody: ReviewFinding[] = [];
  for (const finding of all) {
    if (isAnchored(finding, anchors) && inline.length < maxInline)
      inline.push(finding);
    else inBody.push(finding);
  }
  return { inline, inBody, all };
}
