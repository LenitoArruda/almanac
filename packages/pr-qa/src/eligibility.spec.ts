import { describe, expect, it } from "vitest";
import { evaluateEligibility } from "./eligibility.js";
import { pullRequest } from "./test-helpers.js";

describe("evaluateEligibility", () => {
  it("accepts an open, non-draft PR from the same repository", () => {
    expect(evaluateEligibility(pullRequest())).toEqual({
      eligible: true,
      reason: "eligible",
      notify: false,
    });
  });

  it("refuses a draft without notifying", () => {
    expect(evaluateEligibility(pullRequest({ draft: true }))).toEqual({
      eligible: false,
      reason: "draft",
      notify: false,
    });
  });

  it("refuses a fork and notifies (CA1)", () => {
    const result = evaluateEligibility(
      pullRequest({ headRepo: "someone/repo" }),
    );
    expect(result).toEqual({ eligible: false, reason: "fork", notify: true });
  });

  it("compares repositories case-insensitively", () => {
    expect(
      evaluateEligibility(pullRequest({ headRepo: "Owner/Repo" })).eligible,
    ).toBe(true);
  });

  it("treats a deleted head repository as a fork", () => {
    expect(evaluateEligibility(pullRequest({ headRepo: null }))).toMatchObject({
      eligible: false,
      notify: true,
    });
  });

  it("refuses a closed PR", () => {
    expect(evaluateEligibility(pullRequest({ state: "closed" })).eligible).toBe(
      false,
    );
  });

  it("a fork draft is still a fork", () => {
    expect(
      evaluateEligibility(pullRequest({ headRepo: "x/y", draft: true })).reason,
    ).toBe("fork");
  });
});
