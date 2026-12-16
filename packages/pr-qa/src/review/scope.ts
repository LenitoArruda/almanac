import type { ChangedFile } from "../types.js";
import { annotatePatch, parsePatchLines } from "./diff.js";
import { REVIEW_LIMITS } from "./types.js";

export type ExclusionReason =
  | "generated"
  | "no_patch"
  | "file_limit"
  | "line_limit"
  | "too_large"
  | "size_budget";

export const EXCLUSION_LABELS: Record<ExclusionReason, string> = {
  generated: "generated or lock file",
  no_patch: "no text diff available (binary or too large for GitHub)",
  file_limit: "over the limit of files per review",
  line_limit: "over the limit of changed lines per review",
  too_large: "diff of the file is too large for one message",
  size_budget: "over the size budget of the whole diff",
};

export interface ReviewedFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  /** Patch annotated with the line numbers of the new file, as sent to the model. */
  annotated: string;
  /** Lines of the new file that exist in the diff: the only valid inline anchors. */
  validLines: number[];
}

export interface ExcludedFile {
  filename: string;
  reason: ExclusionReason;
}

export interface ReviewScope {
  reviewed: ReviewedFile[];
  excluded: ExcludedFile[];
  /** True when something was left out: the final comment must say exactly what. */
  partial: boolean;
}

export interface ScopeLimits {
  maxFiles: number;
  maxChangedLines: number;
  maxDiffBytes: number;
  maxFileBytes: number;
}

export const DEFAULT_SCOPE_LIMITS: ScopeLimits = {
  maxFiles: REVIEW_LIMITS.maxFiles,
  maxChangedLines: REVIEW_LIMITS.maxChangedLines,
  maxDiffBytes: REVIEW_LIMITS.maxDiffBytes,
  maxFileBytes: REVIEW_LIMITS.maxMessageBytes - 2_000,
};

const GENERATED =
  /(^|\/)(bun\.lockb?|package-lock\.json|yarn\.lock|pnpm-lock\.yaml|Cargo\.lock|poetry\.lock)$|\.min\.(js|css)$|\.map$/;

function bytes(text: string): number {
  return Buffer.byteLength(text, "utf8");
}

/**
 * Chooses which files go to the model (spec 022 CA2). Files are taken in the order GitHub lists
 * them; one that does not fit a limit is excluded and declared, never cut silently.
 */
export function selectScope(
  files: readonly ChangedFile[],
  limits: ScopeLimits = DEFAULT_SCOPE_LIMITS,
): ReviewScope {
  const reviewed: ReviewedFile[] = [];
  const excluded: ExcludedFile[] = [];
  let changedLines = 0;
  let diffBytes = 0;
  for (const file of files) {
    const skip = (reason: ExclusionReason) =>
      excluded.push({ filename: file.filename, reason });
    if (GENERATED.test(file.filename)) {
      skip("generated");
      continue;
    }
    if (!file.patch) {
      skip("no_patch");
      continue;
    }
    if (reviewed.length >= limits.maxFiles) {
      skip("file_limit");
      continue;
    }
    const fileLines = file.additions + file.deletions;
    if (changedLines + fileLines > limits.maxChangedLines) {
      skip("line_limit");
      continue;
    }
    const annotated = annotatePatch(file.patch);
    const size = bytes(annotated) + bytes(file.filename);
    if (size > limits.maxFileBytes) {
      skip("too_large");
      continue;
    }
    if (diffBytes + size > limits.maxDiffBytes) {
      skip("size_budget");
      continue;
    }
    changedLines += fileLines;
    diffBytes += size;
    reviewed.push({
      filename: file.filename,
      status: file.status,
      additions: file.additions,
      deletions: file.deletions,
      annotated,
      validLines: [...parsePatchLines(file.patch).keys()],
    });
  }
  return { reviewed, excluded, partial: excluded.length > 0 };
}
