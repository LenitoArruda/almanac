/**
 * Output filtering (spec 021 CA10). Same idea as `packages/pr-qa` (kept as a small copy so this
 * workspace does not depend on the QA one; follow-up: extract a shared package). Tests build
 * key-shaped strings at runtime, so this file is the only place with these shapes.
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

/** Every credential-shaped string found in the text (used to vet generated code). */
export function findSecretShapes(text: string): string[] {
  const found: string[] = [];
  for (const pattern of SECRET_PATTERNS) {
    for (const match of text.matchAll(new RegExp(pattern.source, "g")))
      found.push(match[0]);
  }
  return found;
}

const ZERO_WIDTH_SPACE = "\u200b";

/**
 * Neutralizes untrusted inline text before it goes into a comment or a PR body: no mentions (no
 * pings) and no HTML (comments or tags that could spoof the marker or hide content).
 */
export function neutralizeUntrusted(text: string): string {
  return text
    .replace(/@/g, `@${ZERO_WIDTH_SPACE}`)
    .replace(/</g, `<${ZERO_WIDTH_SPACE}`);
}

export function truncate(text: string, maxChars: number): string {
  return text.length <= maxChars
    ? text
    : `${text.slice(0, Math.max(0, maxChars - 1))}…`;
}
