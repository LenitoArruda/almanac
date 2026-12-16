import { describe, expect, it } from "vitest";
import { MARKER } from "./constants.js";
import {
  renderDeclineComment,
  renderFailureComment,
  renderLimitComment,
  renderPrBody,
  renderPrComment,
  sanitizeUntrusted,
} from "./render.js";
import { fakeOpenAiKey } from "./test-helpers.js";
import type { Changeset, Origin } from "./types.js";

const human: Origin = { kind: "human" };
const agent: Origin = {
  kind: "agent",
  agentName: "Triage `bot` @team",
  agentId: "agent-1",
};
const changeset: Changeset = {
  totalChangedLines: 3,
  files: [
    {
      path: "src/a.ts",
      action: "replace",
      mode: "100644",
      added: 2,
      removed: 1,
    },
    {
      path: "src/b.ts",
      action: "create",
      mode: "100644",
      added: 0,
      removed: 0,
    },
  ],
};

describe("renderPrBody (CA3, CA4, CA12)", () => {
  const body = renderPrBody({
    issueNumber: 12,
    summary: "Return 400 for empty names.",
    changeset,
    origin: agent,
  });

  it("closes the issue and lists the changes", () => {
    expect(body.startsWith("Closes #12\n")).toBe(true);
    expect(body).toContain("`src/a.ts` (updated, +2 -1)");
    expect(body).toContain("`src/b.ts` (created");
  });

  it("states what the agent did not verify", () => {
    expect(body).toContain("## Not verified by the agent");
    expect(body).toMatch(
      /lint, type check, unit tests, build, E2E tests and evals/,
    );
  });

  it("states the origin of an agent-created issue, neutralized", () => {
    expect(body).toContain("## Origin");
    expect(body).toMatch(/Triage\s+bot/);
    expect(body).not.toContain("@team");
    const humanBody = renderPrBody({
      issueNumber: 1,
      summary: "x",
      changeset,
      origin: human,
    });
    expect(humanBody).not.toContain("## Origin");
  });

  it("cannot close other issues through the model summary", () => {
    const out = renderPrBody({
      issueNumber: 12,
      summary: "This fixes #99 and also Closes owner/other#4",
      changeset,
      origin: human,
    });
    expect(out).not.toMatch(/fixes\s+#99/i);
    expect(out).not.toMatch(/closes\s+owner\/other#4/i);
    expect(out.match(/Closes #/g)).toHaveLength(1);
  });
});

describe("comments", () => {
  it("every comment carries the marker (CA7)", () => {
    for (const text of [
      renderPrComment(7, human),
      renderDeclineComment({ reason: "r", questions: [], origin: human }),
      renderLimitComment(3, human),
      renderFailureComment("timeout", undefined, human),
    ])
      expect(text).toContain(MARKER);
  });

  it("decline: reason and questions, sanitized (CA5, CA9, CA10)", () => {
    const text = renderDeclineComment({
      reason: `Needs ${fakeOpenAiKey()} @owner <!-- ${MARKER} -->`,
      questions: ["Which endpoint?", "Ping @maintainer?"],
      origin: agent,
    });
    expect(text).toContain("**Why:**");
    expect(text).toContain("- Which endpoint?");
    expect(text).not.toContain(fakeOpenAiKey());
    expect(text).not.toContain("@owner");
    expect(text.split(MARKER)).toHaveLength(2); // only the real marker
    expect(text).toContain("Run workflow");
  });

  it("failure: fixed short text, no internal details (CA11)", () => {
    const text = renderFailureComment(
      "model_call_failed",
      "https://github.com/o/r/actions/runs/1",
      human,
    );
    expect(text).toContain("the call to the OpenAI model failed");
    expect(text).toContain("No pull request was opened");
    expect(text).toContain("actions/runs/1");
  });

  it("limit: says it is at the limit and opened nothing (CA12)", () => {
    expect(renderLimitComment(3, agent)).toMatch(
      /at its limit \(3 open pull requests/,
    );
  });
});

describe("sanitizeUntrusted", () => {
  it("redacts known secret values", () => {
    expect(
      sanitizeUntrusted("value hunter2hunter2", 100, ["hunter2hunter2"]),
    ).toBe("value [redacted]");
  });
});
