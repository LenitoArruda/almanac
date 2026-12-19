import { DEFAULT_LIMITS } from "./config.js";
import type {
  IssueComment,
  IssueInfo,
  Limits,
  OpenPullRequest,
} from "./types.js";

/** Key-shaped strings are assembled at runtime: no secret-looking literal lives in the repo. */
export const fakeOpenAiKey = (): string =>
  ["sk", "proj", "AbCdEfGhIjKlMnOpQrStUv123456"].join("-");
export const fakeGithubToken = (): string =>
  ["gh", "p_"].join("") + "abcdefghijklmnopqrstuvwxyz0123456789";

export function limits(overrides: Partial<Limits> = {}): Limits {
  return { ...DEFAULT_LIMITS, ...overrides };
}

export function issue(overrides: Partial<IssueInfo> = {}): IssueInfo {
  return {
    number: 12,
    title: "Handle empty names",
    body: "The create endpoint accepts an empty name. It should return 400.",
    state: "open",
    isPullRequest: false,
    authorLogin: "owner",
    labels: [],
    ...overrides,
  };
}

export function comment(overrides: Partial<IssueComment> = {}): IssueComment {
  return {
    id: 1,
    body: "hello",
    authorLogin: "someone",
    authorType: "User",
    authorAssociation: "NONE",
    ...overrides,
  };
}

export function pullRequest(
  overrides: Partial<OpenPullRequest> = {},
): OpenPullRequest {
  return {
    number: 40,
    headRef: "agent/issue-5",
    headRepo: "owner/repo",
    baseRepo: "owner/repo",
    ...overrides,
  };
}
