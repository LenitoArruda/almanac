import { describe, expect, it } from "vitest";
import { evaluateReviewEligibility } from "./eligibility.js";
import { pr } from "./test-helpers.js";
import { REVIEW_MARKER } from "./types.js";

const botReview = {
  id: 1,
  body: `${REVIEW_MARKER}\n## Code review: Approved`,
  authorLogin: "github-actions[bot]",
  state: "COMMENTED",
};

describe("evaluateReviewEligibility", () => {
  it("accepts an open, non-draft PR from the same repository (CA1, CA12)", () => {
    expect(evaluateReviewEligibility(pr())).toEqual({
      eligible: true,
      reason: "eligible",
    });
  });

  it("refuses a draft (CA2)", () => {
    expect(evaluateReviewEligibility(pr({ draft: true }))).toEqual({
      eligible: false,
      reason: "draft",
    });
  });

  it("refuses a fork and a PR whose head repository is gone (CA2)", () => {
    expect(
      evaluateReviewEligibility(pr({ headRepo: "other/repo" })).reason,
    ).toBe("fork");
    expect(evaluateReviewEligibility(pr({ headRepo: null })).reason).toBe(
      "fork",
    );
  });

  it("compares repositories case-insensitively", () => {
    expect(
      evaluateReviewEligibility(pr({ headRepo: "Owner/Repo" })).eligible,
    ).toBe(true);
  });

  it("refuses a closed PR", () => {
    expect(evaluateReviewEligibility(pr({ state: "closed" })).reason).toBe(
      "closed",
    );
  });

  it("skips a PR the bot already reviewed (CA9)", () => {
    expect(evaluateReviewEligibility(pr(), [botReview])).toEqual({
      eligible: false,
      reason: "already_reviewed",
    });
  });

  it("ignores the marker when someone else wrote it", () => {
    const spoof = { ...botReview, authorLogin: "mallory" };
    expect(evaluateReviewEligibility(pr(), [spoof]).eligible).toBe(true);
  });

  it("a fork stays a fork even when it was reviewed", () => {
    expect(
      evaluateReviewEligibility(pr({ headRepo: "x/y" }), [botReview]).reason,
    ).toBe("fork");
  });
});
