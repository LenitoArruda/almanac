import type { PullReview } from "../github.js";
import type { PullRequestInfo } from "../types.js";
import { REVIEW_MARKER } from "./types.js";

export type ReviewEligibilityReason =
  "eligible" | "draft" | "fork" | "closed" | "already_reviewed";

export interface ReviewEligibility {
  eligible: boolean;
  reason: ReviewEligibilityReason;
}

export const REVIEW_BOT_LOGIN = "github-actions[bot]";

/** True when the bot already published the final review of this PR (CA9). */
export function hasPublishedReview(
  reviews: readonly PullReview[],
  botLogin: string = REVIEW_BOT_LOGIN,
): boolean {
  return reviews.some(
    (review) =>
      review.authorLogin === botLogin && review.body.includes(REVIEW_MARKER),
  );
}

/**
 * Spec 022 CA2: forks and drafts are never reviewed and never get a comment (unlike the QA of
 * spec 023, no notice is posted). A head repository that is gone counts as a fork. The marker only
 * counts when the bot wrote it, so a user cannot silence the review by pasting it.
 */
export function evaluateReviewEligibility(
  pr: PullRequestInfo,
  reviews: readonly PullReview[] = [],
): ReviewEligibility {
  if (pr.state !== "open") return { eligible: false, reason: "closed" };
  if (!pr.headRepo || pr.headRepo.toLowerCase() !== pr.baseRepo.toLowerCase())
    return { eligible: false, reason: "fork" };
  if (pr.draft) return { eligible: false, reason: "draft" };
  if (hasPublishedReview(reviews))
    return { eligible: false, reason: "already_reviewed" };
  return { eligible: true, reason: "eligible" };
}
