import { describe, expect, it } from "vitest";
import { MARKER } from "./constants.js";
import {
  decideGate,
  hasWriteAccess,
  isAgentBranchOfIssue,
  type GateInput,
} from "./gate.js";
import { comment, issue, limits, pullRequest } from "./test-helpers.js";

function input(overrides: Partial<GateInput> = {}): GateInput {
  return {
    trigger: "issue_opened",
    repo: "owner/repo",
    issue: issue(),
    permission: { permission: "admin", roleName: "admin" },
    comments: [],
    issueBranches: [],
    openPullRequests: [],
    limits: limits(),
    ...overrides,
  };
}

describe("hasWriteAccess (CA2)", () => {
  it.each([
    [{ permission: "admin", roleName: "admin" }, true],
    [{ permission: "write", roleName: "maintain" }, true],
    [{ permission: "write", roleName: "write" }, true],
    [{ permission: "read", roleName: "triage" }, false],
    [{ permission: "read", roleName: "read" }, false],
    [{ permission: "none", roleName: "" }, false],
    [null, false],
  ])("%j -> %s", (permission, expected) => {
    expect(hasWriteAccess(permission)).toBe(expected);
  });
});

describe("decideGate", () => {
  it("runs for an eligible author and picks the branch", () => {
    expect(decideGate(input())).toEqual({
      outcome: "run",
      branch: "agent/issue-12",
    });
  });

  it("skips silently an author without write access (CA2)", () => {
    expect(
      decideGate(
        input({ permission: { permission: "read", roleName: "read" } }),
      ),
    ).toEqual({ outcome: "skip", reason: "not_eligible" });
    expect(decideGate(input({ permission: null }))).toEqual({
      outcome: "skip",
      reason: "not_eligible",
    });
  });

  it("skips pull requests and closed issues", () => {
    expect(
      decideGate(input({ issue: issue({ isPullRequest: true }) })),
    ).toEqual({ outcome: "skip", reason: "not_an_issue" });
    expect(decideGate(input({ issue: issue({ state: "closed" }) }))).toEqual({
      outcome: "skip",
      reason: "closed",
    });
  });

  describe("idempotency (CA7)", () => {
    const botComment = comment({ body: `${MARKER}\nDone`, authorType: "Bot" });

    it("skips an issue that already has the agent comment", () => {
      expect(decideGate(input({ comments: [botComment] }))).toEqual({
        outcome: "skip",
        reason: "already_processed",
      });
    });

    it("skips an issue that already has an agent branch", () => {
      expect(decideGate(input({ issueBranches: ["agent/issue-12"] }))).toEqual({
        outcome: "skip",
        reason: "already_processed",
      });
    });

    it("ignores the marker pasted by a stranger", () => {
      const forged = comment({
        body: MARKER,
        authorType: "User",
        authorAssociation: "NONE",
      });
      expect(decideGate(input({ comments: [forged] })).outcome).toBe("run");
    });

    it("accepts the marker written by a collaborator account (token of a person)", () => {
      const own = comment({
        body: MARKER,
        authorType: "User",
        authorAssociation: "OWNER",
      });
      expect(decideGate(input({ comments: [own] })).outcome).toBe("skip");
    });

    it("a manual rerun ignores the earlier outcome and takes a new branch name", () => {
      expect(
        decideGate(
          input({
            trigger: "manual",
            comments: [botComment],
            issueBranches: ["agent/issue-12"],
          }),
        ),
      ).toEqual({ outcome: "run", branch: "agent/issue-12-2" });
    });

    it("never opens a second PR while one is open for the issue, even manually", () => {
      const open = pullRequest({ headRef: "agent/issue-12-2" });
      expect(
        decideGate(input({ trigger: "manual", openPullRequests: [open] })),
      ).toEqual({ outcome: "skip", reason: "open_pr_exists" });
    });

    it("does not confuse issue 12 with issue 120", () => {
      expect(isAgentBranchOfIssue("agent/issue-120", 12)).toBe(false);
      expect(isAgentBranchOfIssue("agent/issue-12-3", 12)).toBe(true);
    });
  });

  describe("concurrency limit (CA12)", () => {
    const three = [1, 2, 3].map((n) =>
      pullRequest({ number: n, headRef: `agent/issue-${n}` }),
    );

    it("answers `limit` at three open agent PRs", () => {
      expect(decideGate(input({ openPullRequests: three }))).toEqual({
        outcome: "limit",
      });
    });

    it("counts only agent PRs from the repository itself", () => {
      const others = [
        pullRequest({ number: 9, headRef: "feature/x" }),
        pullRequest({
          number: 10,
          headRef: "agent/issue-77",
          headRepo: "fork/repo",
        }),
      ];
      expect(
        decideGate(
          input({ openPullRequests: [...three.slice(0, 2), ...others] }),
        ).outcome,
      ).toBe("run");
    });

    it("honors a configured limit", () => {
      expect(
        decideGate(
          input({
            openPullRequests: three.slice(0, 1),
            limits: limits({ maxOpenPrs: 1 }),
          }),
        ),
      ).toEqual({ outcome: "limit" });
    });

    it("checks eligibility before the limit (no comment for strangers)", () => {
      expect(
        decideGate(input({ openPullRequests: three, permission: null })),
      ).toEqual({ outcome: "skip", reason: "not_eligible" });
    });
  });
});
