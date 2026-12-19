/** Severity of a review finding (spec 022 CA3). Only `blocking` makes the verdict Rejected. */
export type ReviewSeverity = "blocking" | "important" | "suggestion";

export const REVIEW_SEVERITIES: readonly ReviewSeverity[] = [
  "blocking",
  "important",
  "suggestion",
];

export const SEVERITY_LABELS: Record<ReviewSeverity, string> = {
  blocking: "Blocking",
  important: "Important",
  suggestion: "Suggestion",
};

export interface ReviewFinding {
  severity: ReviewSeverity;
  title: string;
  message: string;
  /** Replacement or fix proposed by the reviewer, shown in a code block. */
  suggestion?: string;
  file?: string;
  line?: number;
  /** `code` findings come from the deterministic scan, `model` ones from the OpenAI answer. */
  source: "model" | "code";
}

export type ReviewVerdict = "Approved" | "Rejected";

/** Hidden marker of the final review body: identifies it for idempotency (CA9). */
export const REVIEW_MARKER = "<!-- almanac-pr-review -->";
/** Hidden marker of the "review not completed" notice (CA11). */
export const FAILURE_MARKER = "<!-- almanac-pr-review-failure -->";
/** Prefix of the hidden marker inside each inline comment; the id is the finding index. */
export const INLINE_MARKER_PREFIX = "<!-- almanac-pr-review:";

/** Default limits of the spec (section 4): files, changed lines and inline comments. */
export const REVIEW_LIMITS = {
  maxFiles: 30,
  maxChangedLines: 2000,
  maxInlineComments: 30,
  /** Total bytes of diff sent to the model. */
  maxDiffBytes: 240_000,
  /** One argv string is at most 131072 bytes on Linux; stay well below it. */
  maxMessageBytes: 100_000,
} as const;
