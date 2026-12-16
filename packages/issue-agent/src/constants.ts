/** Hidden marker of the one comment the agent leaves per processed issue (spec 021 CA7). */
export const MARKER = "<!-- almanac-issue-agent -->";

export const BRANCH_PREFIX = "agent/issue-";

export const DEFAULT_ORIGIN_LABEL = "almanac-agent";

export const CONVENTIONAL_TYPES = [
  "feat",
  "fix",
  "docs",
  "style",
  "refactor",
  "perf",
  "test",
  "build",
  "ci",
  "chore",
  "revert",
] as const;
