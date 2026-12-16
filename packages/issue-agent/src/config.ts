import type { Limits } from "./types.js";

export const DEFAULT_LIMITS: Limits = {
  maxFiles: 10,
  maxLines: 500,
  maxOpenPrs: 3,
  maxContextChars: 60_000,
  maxContextBytes: 120_000,
  maxFileChars: 100_000,
};

export const DEFAULT_MODEL = "gpt-4o-mini";

function positiveInt(value: string | undefined, fallback: number): number {
  if (!value || !/^\d+$/.test(value.trim())) return fallback;
  const parsed = Number(value.trim());
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

/** Reads the limits from an environment object; absent, invalid or zero values use the default. */
export function readLimits(env: Record<string, string | undefined>): Limits {
  return {
    ...DEFAULT_LIMITS,
    maxFiles: positiveInt(
      env["ISSUE_AGENT_MAX_FILES"],
      DEFAULT_LIMITS.maxFiles,
    ),
    maxLines: positiveInt(
      env["ISSUE_AGENT_MAX_LINES"],
      DEFAULT_LIMITS.maxLines,
    ),
    maxOpenPrs: positiveInt(
      env["ISSUE_AGENT_MAX_OPEN_PRS"],
      DEFAULT_LIMITS.maxOpenPrs,
    ),
    maxContextChars: positiveInt(
      env["ISSUE_AGENT_MAX_CONTEXT_CHARS"],
      DEFAULT_LIMITS.maxContextChars,
    ),
  };
}

/** The model name goes to the CLI as one argv element; only plain model-name characters pass. */
export function readModel(env: Record<string, string | undefined>): string {
  const value = env["ISSUE_AGENT_MODEL"]?.trim();
  return value && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,63}$/.test(value)
    ? value
    : DEFAULT_MODEL;
}
