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
