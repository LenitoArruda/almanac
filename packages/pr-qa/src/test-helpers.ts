import type { CheckId, CheckResult, PullRequestInfo } from "./types.js";

/** Key-shaped strings are assembled at runtime: no secret-looking literal lives in the repo. */
export const fakeAnthropicKey = (): string =>
  ["sk", "ant", "api03", "AbCdEfGhIjKlMnOpQrStUv"].join("-");
export const fakeGithubToken = (): string =>
  ["gh", "p_"].join("") + "abcdefghijklmnopqrstuvwxyz0123456789";
export const fakeStripeKey = (): string =>
  ["sk", "live", "abcdefghijklmnop1234"].join("_");

export function check(
  id: CheckId,
  status: CheckResult["status"],
  extra: Partial<CheckResult> = {},
): CheckResult {
  return {
    id,
    command: `bun run ${id}`,
    status,
    exitCode: status === "passed" ? 0 : status === "failed" ? 1 : null,
    durationMs: 1200,
    outputTail: "",
    ...extra,
  };
}

/** All commands passed except the integration suite (which does not exist). */
export function greenChecks(): CheckResult[] {
  return [
    check("install", "passed"),
    check("lint", "passed"),
    check("types", "passed"),
    check("unit", "passed"),
    check("build", "passed"),
    check("e2e", "passed"),
    check("evals", "passed"),
    check("integration", "not_run", {
      reason: "no integration test suite exists",
    }),
  ];
}

export function pullRequest(
  overrides: Partial<PullRequestInfo> = {},
): PullRequestInfo {
  return {
    number: 7,
    title: "feat: add thing",
    body: "Closes #3. Adds the thing described in the issue.",
    draft: false,
    state: "open",
    headSha: "abcdef1234567890abcdef1234567890abcdef12",
    headRepo: "owner/repo",
    baseRepo: "owner/repo",
    baseRef: "main",
    author: "dev",
    ...overrides,
  };
}
