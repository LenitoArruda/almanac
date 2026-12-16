import { BRANCH_PREFIX, MARKER } from "./constants.js";
import { chooseBranchName } from "./commit.js";
import type {
  CollaboratorPermission,
  IssueComment,
  IssueInfo,
  Limits,
  OpenPullRequest,
} from "./types.js";

export type Trigger = "issue_opened" | "manual";

export type SkipReason =
  | "not_an_issue"
  | "closed"
  | "not_eligible"
  | "already_processed"
  | "open_pr_exists";

export type GateDecision =
  | { outcome: "skip"; reason: SkipReason }
  | { outcome: "limit" }
  | { outcome: "run"; branch: string };

export interface GateInput {
  trigger: Trigger;
  repo: string;
  issue: IssueInfo;
  /** `null` when the author is not a collaborator. */
  permission: CollaboratorPermission | null;
  comments: IssueComment[];
  /** Branch names under `agent/issue-<n>` that already exist. */
  issueBranches: string[];
  /** All open pull requests of the repository. */
  openPullRequests: OpenPullRequest[];
  limits: Limits;
}

const WRITE_ROLES = new Set(["admin", "maintain", "write"]);
const WRITE_PERMISSIONS = new Set(["admin", "write"]);

/** Spec 021 CA2: only people with write access to the repository (admin, maintain or write). */
export function hasWriteAccess(
  permission: CollaboratorPermission | null,
): boolean {
  if (!permission) return false;
  return (
    WRITE_ROLES.has(permission.roleName.toLowerCase()) ||
    WRITE_PERMISSIONS.has(permission.permission.toLowerCase())
  );
}

const TRUSTED_ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

/**
 * A comment counts as the agent's only when it has the marker and was written by a bot or by a
 * collaborator, so a stranger cannot silence the agent by pasting the marker.
 */
export function isAgentComment(comment: IssueComment): boolean {
  return (
    comment.body.includes(MARKER) &&
    (comment.authorType === "Bot" ||
      TRUSTED_ASSOCIATIONS.has(comment.authorAssociation))
  );
}

export function isAgentBranchOfIssue(
  headRef: string,
  issueNumber: number,
): boolean {
  const base = `${BRANCH_PREFIX}${issueNumber}`;
  return headRef === base || new RegExp(`^${base}-\\d+$`).test(headRef);
}

function isAgentPullRequest(pr: OpenPullRequest): boolean {
  return (
    pr.headRef.startsWith(BRANCH_PREFIX) &&
    pr.headRepo !== null &&
    pr.headRepo.toLowerCase() === pr.baseRepo.toLowerCase()
  );
}

/**
 * Decides, before any model call, whether the run goes on (CA2, CA7, CA12). The order matters:
 * ineligible authors never reach the idempotency or limit checks, so they get no comment.
 */
export function decideGate(input: GateInput): GateDecision {
  const { issue } = input;
  if (issue.isPullRequest) return { outcome: "skip", reason: "not_an_issue" };
  if (issue.state !== "open") return { outcome: "skip", reason: "closed" };
  if (!hasWriteAccess(input.permission))
    return { outcome: "skip", reason: "not_eligible" };

  const openForIssue = input.openPullRequests.some(
    (pr) =>
      isAgentPullRequest(pr) && isAgentBranchOfIssue(pr.headRef, issue.number),
  );
  if (openForIssue) return { outcome: "skip", reason: "open_pr_exists" };

  // A manual run is the documented way to run again: it ignores the earlier outcome.
  if (input.trigger === "issue_opened") {
    const processed =
      input.comments.some(isAgentComment) || input.issueBranches.length > 0;
    if (processed) return { outcome: "skip", reason: "already_processed" };
  }

  const openAgentPrs = input.openPullRequests.filter(isAgentPullRequest);
  if (openAgentPrs.length >= input.limits.maxOpenPrs)
    return { outcome: "limit" };

  return {
    outcome: "run",
    branch: chooseBranchName(issue.number, input.issueBranches),
  };
}
