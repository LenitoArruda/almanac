/**
 * Output filtering (spec 023 CA12): nothing that looks like a credential, and no exact value of a
 * secret of the job, reaches a log or a comment. Fixtures in tests build key-shaped strings at
 * runtime, so this file is the only place with these shapes.
 */
const SECRET_PATTERNS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bsk-ant-[A-Za-z0-9_-]{10,}/g,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/g,
  /\b(?:sk|rk|pk)_live_[A-Za-z0-9]{10,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
];

export const REDACTED = "[redacted]";

const MIN_SECRET_LENGTH = 8;

/** Collects the secret values of an environment object (names that look like credentials). */
export function collectSecretValues(
  env: Record<string, string | undefined>,
): string[] {
  const values: string[] = [];
  for (const [name, value] of Object.entries(env)) {
    if (!value || value.length < MIN_SECRET_LENGTH) continue;
    if (/(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/i.test(name))
      values.push(value);
  }
  return values;
}

/** Masks exact secret values first (longest first), then credential-shaped strings. */
export function redactSecrets(
  text: string,
  knownValues: readonly string[] = [],
): string {
  let out = text;
  const values = knownValues
    .filter((value) => value.length >= MIN_SECRET_LENGTH)
    .sort((a, b) => b.length - a.length);
  for (const value of values) out = out.split(value).join(REDACTED);
  for (const pattern of SECRET_PATTERNS) out = out.replace(pattern, REDACTED);
  return out;
}

/** True when the text holds something shaped like a credential (used by the diff scan). */
export function containsSecretShape(text: string): boolean {
  return SECRET_PATTERNS.some((pattern) => {
    pattern.lastIndex = 0;
    const found = pattern.test(text);
    pattern.lastIndex = 0;
    return found;
  });
}

/** Keeps the end of the text, where test runners print their summaries. */
export function truncateTail(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `[... ${text.length - maxChars} characters omitted ...]\n${text.slice(text.length - maxChars)}`;
}

export function truncateHead(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n[... ${text.length - maxChars} characters omitted ...]`;
}

const ZERO_WIDTH_SPACE = "\u200b";

/**
 * Neutralizes untrusted inline text before it goes into a comment: no mentions (no pings) and no
 * HTML (comments or tags that could spoof the marker or hide content).
 */
export function neutralizeUntrusted(text: string): string {
  return text
    .replace(/@/g, `@${ZERO_WIDTH_SPACE}`)
    .replace(/</g, `<${ZERO_WIDTH_SPACE}`);
}

/** Inside a code fence only an HTML comment matters (it could spoof the comment marker). */
export function neutralizeLog(text: string): string {
  return text.replace(/<!--/g, `<${ZERO_WIDTH_SPACE}!--`);
}

/** Wraps text in a fenced block whose fence is longer than any backtick run inside it. */
export function fenceBlock(text: string): string {
  const runs = text.match(/`+/g) ?? [];
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 0);
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}text\n${text}\n${fence}`;
}
