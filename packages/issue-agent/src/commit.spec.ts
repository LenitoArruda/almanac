import { describe, expect, it } from "vitest";
import {
  chooseBranchName,
  formatCommitMessage,
  formatConventionalTitle,
} from "./commit.js";

describe("formatConventionalTitle", () => {
  it("accepts a valid header and lowercases the first letter", () => {
    expect(formatConventionalTitle("fix(api): Handle empty name")).toBe(
      "fix(api): handle empty name",
    );
    expect(formatConventionalTitle("docs: update the QA guide.")).toBe(
      "docs: update the QA guide",
    );
  });

  it.each([
    "Fix the bug",
    "wip: stuff here",
    "fix(API): upper scope",
    "feat!: breaking",
    "fix: ",
    "fix: ab",
    "fix: caf\u00e9 no acento",
    `fix: ${"x".repeat(80)}`,
    "fix:missing space",
  ])("refuses %j", (title) => {
    expect(formatConventionalTitle(title)).toBeNull();
  });

  it("collapses whitespace and newlines", () => {
    expect(formatConventionalTitle("feat:   add   thing\nnow")).toBe(
      "feat: add thing now",
    );
  });
});

describe("branch and message", () => {
  it("uses the issue number and finds the first free suffix", () => {
    expect(chooseBranchName(12, [])).toBe("agent/issue-12");
    expect(chooseBranchName(12, ["agent/issue-12"])).toBe("agent/issue-12-2");
    expect(chooseBranchName(12, ["agent/issue-12", "agent/issue-12-2"])).toBe(
      "agent/issue-12-3",
    );
  });

  it("references the issue in the commit body", () => {
    expect(formatCommitMessage("fix: x y z", 9)).toBe(
      "fix: x y z\n\nRefs #9\n",
    );
  });
});
