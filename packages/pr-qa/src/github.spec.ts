import { describe, expect, it } from "vitest";
import { GitHubClient } from "./github.js";

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("GitHubClient", () => {
  it("maps the pull request, tolerating a missing head repo", async () => {
    const calls: string[] = [];
    const client = new GitHubClient("o/r", "t", async (url) => {
      calls.push(String(url));
      return jsonResponse({
        title: "T",
        body: null,
        draft: true,
        state: "open",
        head: { sha: "s", repo: null },
        base: { ref: "main", repo: { full_name: "o/r" } },
        user: { login: "u" },
      });
    });
    const pr = await client.getPullRequest(9);
    expect(pr).toMatchObject({
      number: 9,
      draft: true,
      headRepo: null,
      baseRepo: "o/r",
      body: "",
      author: "u",
    });
    expect(calls[0]).toBe("https://api.github.com/repos/o/r/pulls/9");
  });

  it("paginates comments until a short page", async () => {
    const pages: string[] = [];
    const client = new GitHubClient("o/r", "t", async (url) => {
      pages.push(String(url));
      const page = Number(new URL(String(url)).searchParams.get("page"));
      const size = page === 1 ? 100 : 2;
      return jsonResponse(
        Array.from({ length: size }, (_, i) => ({
          id: page * 1000 + i,
          body: "b",
          user: { login: "x" },
        })),
      );
    });
    expect(await client.listComments(1)).toHaveLength(102);
    expect(pages).toHaveLength(2);
  });

  it("creates and updates comments with the right verbs and never leaks the token in errors", async () => {
    const seen: { method?: string; url: string }[] = [];
    const client = new GitHubClient(
      "o/r",
      "secret-token-value",
      async (url, init) => {
        seen.push({ method: init?.method, url: String(url) });
        return jsonResponse({ id: 5, body: "b", user: { login: "bot" } });
      },
    );
    await client.createComment(3, "x");
    await client.updateComment(5, "y");
    expect(seen.map((s) => s.method)).toEqual(["POST", "PATCH"]);
    expect(seen[1]?.url).toContain("/issues/comments/5");

    const failing = new GitHubClient("o/r", "secret-token-value", async () =>
      jsonResponse({}, 403),
    );
    await expect(failing.listComments(1)).rejects.toThrow(/403/);
    await expect(failing.listComments(1)).rejects.not.toThrow(
      /secret-token-value/,
    );
  });

  it("returns null for an issue that cannot be read", async () => {
    const client = new GitHubClient("o/r", "t", async () =>
      jsonResponse({}, 404),
    );
    expect(await client.getIssue(1)).toBeNull();
  });
});

describe("GitHubClient reviews (spec 022)", () => {
  it("creates a review with the inline comments in one call", async () => {
    const requests: { url: string; method?: string; body: unknown }[] = [];
    const client = new GitHubClient("o/r", "t", async (url, init) => {
      requests.push({
        url: String(url),
        method: init?.method,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return jsonResponse({
        id: 11,
        body: "b",
        user: { login: "bot" },
        state: "COMMENTED",
      });
    });
    const review = await client.createReview(7, {
      commitId: "sha1",
      body: "body",
      event: "COMMENT",
      comments: [{ path: "a.ts", line: 3, side: "RIGHT", body: "c" }],
    });
    expect(review).toEqual({
      id: 11,
      body: "b",
      authorLogin: "bot",
      state: "COMMENTED",
    });
    expect(requests[0]).toMatchObject({
      url: "https://api.github.com/repos/o/r/pulls/7/reviews",
      method: "POST",
      body: {
        commit_id: "sha1",
        body: "body",
        event: "COMMENT",
        comments: [{ path: "a.ts", line: 3, side: "RIGHT", body: "c" }],
      },
    });
  });

  it("lists reviews and review comments with their links", async () => {
    const client = new GitHubClient("o/r", "t", async (url) =>
      String(url).includes("/comments")
        ? jsonResponse([
            { id: 1, body: "x", html_url: "https://h/1", path: "a.ts" },
          ])
        : jsonResponse([
            { id: 2, body: "y", user: { login: "u" }, state: "APPROVED" },
          ]),
    );
    expect(await client.listReviews(7)).toEqual([
      { id: 2, body: "y", authorLogin: "u", state: "APPROVED" },
    ]);
    expect(await client.listReviewComments(7, 2)).toEqual([
      { id: 1, body: "x", htmlUrl: "https://h/1", path: "a.ts" },
    ]);
  });

  it("updates the review body with PUT", async () => {
    const calls: string[] = [];
    const client = new GitHubClient("o/r", "t", async (url, init) => {
      calls.push(`${init?.method} ${String(url)}`);
      return jsonResponse({});
    });
    await client.updateReviewBody(7, 11, "new");
    expect(calls).toEqual([
      "PUT https://api.github.com/repos/o/r/pulls/7/reviews/11",
    ]);
  });

  it("raises an error that carries the HTTP status", async () => {
    const client = new GitHubClient("o/r", "t", async () =>
      jsonResponse({}, 422),
    );
    await expect(
      client.createReview(7, {
        commitId: "s",
        body: "b",
        event: "COMMENT",
        comments: [],
      }),
    ).rejects.toMatchObject({ name: "GitHubApiError", status: 422 });
  });
});
