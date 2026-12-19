import type { PullRequestInfo } from "./types.js";

export type EligibilityReason =
  "eligible" | "draft" | "fork" | "closed" | "unknown_head";

export interface Eligibility {
  eligible: boolean;
  reason: EligibilityReason;
  /** The PR gets the fork notice comment (CA1); drafts and closed PRs get nothing. */
  notify: boolean;
}

/**
 * Spec 023 CA1: only PRs from the repository itself and out of draft run the QA.
 * A PR whose head repository is gone (deleted fork) counts as a fork.
 */
export function evaluateEligibility(pr: PullRequestInfo): Eligibility {
  if (pr.state !== "open")
    return { eligible: false, reason: "closed", notify: false };
  if (!pr.headRepo || pr.headRepo.toLowerCase() !== pr.baseRepo.toLowerCase()) {
    return {
      eligible: false,
      reason: pr.headRepo ? "fork" : "unknown_head",
      notify: true,
    };
  }
  if (pr.draft) return { eligible: false, reason: "draft", notify: false };
  return { eligible: true, reason: "eligible", notify: false };
}
