import { BRANCH_PREFIX, CONVENTIONAL_TYPES } from "./constants.js";

/** First free name among `agent/issue-<n>`, `agent/issue-<n>-2`, `agent/issue-<n>-3`... */
export function chooseBranchName(
  issueNumber: number,
  existing: readonly string[],
): string {
  const taken = new Set(existing.map((name) => name.toLowerCase()));
  const base = `${BRANCH_PREFIX}${issueNumber}`;
  if (!taken.has(base)) return base;
  for (let suffix = 2; ; suffix++) {
    const candidate = `${base}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

export const MAX_TITLE_LENGTH = 72;

/**
 * Parses a Conventional Commits header (`type(scope)!: description`) and returns the normalized
 * title, or `null` when it does not meet the project rules (RULES.md section 6, commitlint
 * `config-conventional`): allowed type, optional lowercase scope, a non-empty description in
 * lowercase-initial style, no trailing period, at most 72 characters.
 */
export function formatConventionalTitle(raw: string): string | null {
  const header = raw.replace(/\s+/g, " ").trim();
  const match = /^([a-z]+)(?:\(([a-z0-9][a-z0-9-]{0,30})\))?(!)?: (.+)$/.exec(
    header,
  );
  if (!match) return null;
  const [, type, scope, breaking, description] = match as unknown as [
    string,
    string,
    string | undefined,
    string | undefined,
    string,
  ];
  if (!(CONVENTIONAL_TYPES as readonly string[]).includes(type)) return null;
  // The agent never ships breaking changes on its own.
  if (breaking) return null;
  let text = description.trim().replace(/\.+$/, "");
  if (text.length < 3) return null;
  text = text.charAt(0).toLowerCase() + text.slice(1);
  if (/[^\x20-\x7e]/.test(text)) return null;
  const title = `${type}${scope ? `(${scope})` : ""}: ${text}`;
  return title.length <= MAX_TITLE_LENGTH ? title : null;
}

export function formatCommitMessage(
  title: string,
  issueNumber: number,
): string {
  return `${title}\n\nRefs #${issueNumber}\n`;
}
