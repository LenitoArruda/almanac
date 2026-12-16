import { describe, expect, it } from "vitest";
import { GitHubApiError } from "../github.js";
import { publishFailureNotice, publishReview } from "./publish.js";
import {
  SAMPLE_LINES,
  fakeClient,
  fakeOpenAiKey,
  sampleScope,
  validation,
} from "./test-helpers.js";
import { FAILURE_MARKER, REVIEW_MARKER, type ReviewFinding } from "./types.js";

const now = new Date("2026-12-15T12:00:00.000Z");
const finding = (overrides: Partial<ReviewFinding> = {}): ReviewFinding => ({
  severity: "suggestion",
  title: "Title",
  message: "Message",
  source: "model",
  ...overrides,
});
const base = {
  prNumber: 7,
  commitSha: "abcdef1234567890",
  summary: "Summary.",
  scope: sampleScope("src/a.ts"),
  now,
};

describe("publishReview", () => {
  it("creates one review: inline only on diff lines, blocking verdict in the body (CA3-CA5)", async () => {
    const { client, state } = fakeClient();
    const result = await publishReview(client, {
      ...base,
      findings: [
        finding({
          severity: "blocking",
          title: "Bug",
          file: "src/a.ts",
          line: 2,
        }),
        finding({ title: "Floating", file: "src/a.ts", line: 500 }),
        finding({ severity: "important", title: "No file" }),
      ],
    });
    expect(result).toMatchObject({
      action: "published",
      verdict: "Rejected",
      event: "COMMENT",
      inlineCount: 1,
    });
    expect(state.created).toHaveLength(1);
    const [review] = state.created;
    expect(review?.commitId).toBe(base.commitSha);
    expect(review?.comments).toEqual([
      expect.objectContaining({ path: "src/a.ts", line: 2, side: "RIGHT" }),
    ]);
    expect(review?.body).toContain("## Code review: Rejected");
    for (const comment of review?.comments ?? [])
      expect(SAMPLE_LINES).toContain(comment.line);
  });

  it("approves a clean review (CA13 clean case)", async () => {
    const { client, state } = fakeClient();
    const result = await publishReview(client, { ...base, findings: [] });
    expect(result).toMatchObject({ verdict: "Approved", inlineCount: 0 });
    expect(state.created[0]?.body).toContain("## Code review: Approved");
    expect(state.created[0]?.comments).toEqual([]);
  });

  it("is idempotent: a PR the bot already reviewed is skipped (CA9)", async () => {
    const { client, state } = fakeClient();
    await publishReview(client, { ...base, findings: [] });
    const again = await publishReview(client, { ...base, findings: [] });
    expect(again).toEqual({ action: "skipped", reason: "already_reviewed" });
    expect(state.created).toHaveLength(1);
  });

  it("ignores the marker pasted by somebody else", async () => {
    const { client, state } = fakeClient({
      reviews: [
        {
          id: 1,
          body: REVIEW_MARKER,
          authorLogin: "mallory",
          state: "COMMENTED",
        },
      ],
    });
    const result = await publishReview(client, { ...base, findings: [] });
    expect(result.action).toBe("published");
    expect(state.created).toHaveLength(1);
  });

  it("adds links to the inline comments in a second phase (CA4)", async () => {
    const { client, state } = fakeClient();
    await publishReview(client, {
      ...base,
      findings: [
        finding({
          severity: "blocking",
          title: "Bug",
          file: "src/a.ts",
          line: 3,
        }),
      ],
    });
    expect(state.updatedBodies).toHaveLength(1);
    expect(state.updatedBodies[0]?.body).toContain(
      "https://example.test/pull/7#discussion_r9000",
    );
    expect(state.updatedBodies[0]?.body).toContain("## Code review: Rejected");
  });

  it("keeps the published review when the link update fails", async () => {
    const { client, state } = fakeClient({ failUpdateBody: true });
    const result = await publishReview(client, {
      ...base,
      findings: [finding({ severity: "blocking", file: "src/a.ts", line: 3 })],
    });
    expect(result.action).toBe("published");
    expect(state.created).toHaveLength(1);
  });

  describe("formal state (CA6, opt-in)", () => {
    it("uses COMMENT by default, whatever the verdict", async () => {
      const { client, state } = fakeClient();
      await publishReview(client, {
        ...base,
        findings: [finding({ severity: "blocking" })],
      });
      expect(state.created[0]?.event).toBe("COMMENT");
    });

    it("requests changes on Rejected and approves on Approved when enabled", async () => {
      const rejected = fakeClient();
      await publishReview(rejected.client, {
        ...base,
        formalState: true,
        findings: [finding({ severity: "blocking" })],
      });
      expect(rejected.state.created[0]?.event).toBe("REQUEST_CHANGES");
      const approved = fakeClient();
      await publishReview(approved.client, {
        ...base,
        formalState: true,
        findings: [],
      });
      expect(approved.state.created[0]?.event).toBe("APPROVE");
    });

    it("falls back to COMMENT when the account cannot approve (422), verdict kept in the text", async () => {
      const { client, state } = fakeClient({
        refuse: (_attempt, review) =>
          review.event !== "COMMENT" ? validation() : undefined,
      });
      const result = await publishReview(client, {
        ...base,
        formalState: true,
        findings: [],
      });
      expect(result).toMatchObject({ event: "COMMENT", verdict: "Approved" });
      expect(state.created).toHaveLength(1);
      expect(state.created[0]?.body).toContain("**Verdict: Approved**");
    });
  });

  it("moves findings to the body when GitHub refuses the inline comments (422), verdict unchanged", async () => {
    const { client, state } = fakeClient({
      refuse: (_attempt, review) =>
        review.comments.length > 0 ? validation() : undefined,
    });
    const result = await publishReview(client, {
      ...base,
      findings: [
        finding({
          severity: "blocking",
          title: "Bug",
          message: "Explained.",
          file: "src/a.ts",
          line: 2,
        }),
      ],
    });
    expect(result).toMatchObject({
      verdict: "Rejected",
      inlineCount: 0,
      inlineFailed: true,
    });
    expect(state.created).toHaveLength(1);
    expect(state.created[0]?.comments).toEqual([]);
    expect(state.created[0]?.body).toContain("**Bug**: Explained.");
  });

  it("does not hide errors that are not validation errors (CA11: nothing partial)", async () => {
    const { client, state } = fakeClient({
      refuse: () => new GitHubApiError("down", 502),
    });
    await expect(
      publishReview(client, { ...base, findings: [] }),
    ).rejects.toThrow("down");
    expect(state.created).toHaveLength(0);
  });

  it("filters secrets from everything it publishes", async () => {
    const key = fakeOpenAiKey();
    const { client, state } = fakeClient();
    await publishReview(client, {
      ...base,
      summary: `Leaked ${key}`,
      findings: [
        finding({
          severity: "blocking",
          message: `see ${key}`,
          file: "src/a.ts",
          line: 2,
        }),
      ],
      redact: (text) => text.split(key).join("[redacted]"),
    });
    const published = JSON.stringify(state.created);
    expect(published).not.toContain(key);
    expect(published).toContain("[redacted]");
  });

  it("turns the failure notice into a resolved one once the review succeeds", async () => {
    const { client, state } = fakeClient({
      comments: [
        {
          id: 3,
          body: `${FAILURE_MARKER}\nnot completed`,
          authorLogin: "github-actions[bot]",
        },
      ],
    });
    await publishReview(client, { ...base, findings: [] });
    expect(state.comments[0]?.body).toContain("completed later");
  });
});

describe("publishFailureNotice (CA11)", () => {
  const input = { reason: "The model job failed.", commitSha: "abcdef12", now };

  it("creates one notice and updates it on the next failure", async () => {
    const { client, state } = fakeClient();
    expect(await publishFailureNotice(client, 7, input)).toBe("created");
    expect(await publishFailureNotice(client, 7, input)).toBe("updated");
    expect(state.comments).toHaveLength(1);
    expect(state.comments[0]?.body).toContain("no verdict");
  });

  it("stays silent when the review was already published", async () => {
    const { client, state } = fakeClient({
      reviews: [
        {
          id: 1,
          body: REVIEW_MARKER,
          authorLogin: "github-actions[bot]",
          state: "COMMENTED",
        },
      ],
    });
    expect(await publishFailureNotice(client, 7, input)).toBe("skipped");
    expect(state.comments).toHaveLength(0);
  });
});
