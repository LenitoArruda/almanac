import { describe, expect, it } from "vitest";
import { GitHubClient, GitHubError } from "./github.js";
import type { Changeset } from "./types.js";

interface Call {
  method: string;
  url: string;
  body: unknown;
  auth: string | undefined;
}

type Route = unknown | ((call: Call) => unknown);

/** Routes are matched by `METHOD /path` prefix, longest first. */
function fakeFetch(routes: Record<string, Route>, calls: Call[]): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    const call: Call = {
      method,
      url,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      auth: (init?.headers as Record<string, string> | undefined)?.[
        "Authorization"
      ],
    };
    calls.push(call);
    const target = `${method} ${url.replace("https://api.github.com/repos/o/r", "")}`;
    const key = Object.keys(routes)
      .sort((a, b) => b.length - a.length)
      .find((k) => target.startsWith(k));
    if (!key) return new Response("{}", { status: 404 });
    const value = routes[key];
    const payload =
      typeof value === "function"
        ? (value as (c: Call) => unknown)(call)
        : value;
    if (payload instanceof Response) return payload;
    return new Response(JSON.stringify(payload), { status: 200 });
  }) as typeof fetch;
}

describe("GitHubClient", () => {
  it("reads an issue, flagging pull requests", async () => {
    const calls: Call[] = [];
    const github = new GitHubClient(
      "o/r",
      "tok",
      fakeFetch(
        {
          "GET /issues/5": {
            title: "T",
            body: "B",
            state: "open",
            user: { login: "ann" },
            labels: [{ name: "bug" }, "plain"],
            pull_request: { url: "x" },
          },
        },
        calls,
      ),
    );
    expect(await github.getIssue(5)).toEqual({
      number: 5,
      title: "T",
      body: "B",
      state: "open",
      isPullRequest: true,
      authorLogin: "ann",
      labels: ["bug", "plain"],
    });
    expect(calls[0]?.auth).toBe("Bearer tok");
  });

  it("returns null permission for a non-collaborator and throws on other errors (fail closed)", async () => {
    const notFound = new GitHubClient("o/r", "t", fakeFetch({}, []));
    expect(await notFound.getCollaboratorPermission("stranger")).toBeNull();

    const broken = new GitHubClient(
      "o/r",
      "t",
      fakeFetch(
        { "GET /collaborators": new Response("{}", { status: 403 }) },
        [],
      ),
    );
    await expect(
      broken.getCollaboratorPermission("ann"),
    ).rejects.toBeInstanceOf(GitHubError);
  });

  it("reads the permission and role of a collaborator", async () => {
    const github = new GitHubClient(
      "o/r",
      "t",
      fakeFetch(
        {
          "GET /collaborators/ann/permission": {
            permission: "write",
            role_name: "maintain",
          },
        },
        [],
      ),
    );
    expect(await github.getCollaboratorPermission("ann")).toEqual({
      permission: "write",
      roleName: "maintain",
    });
  });

  it("paginates comments", async () => {
    const page = (n: number, count: number) =>
      Array.from({ length: count }, (_, i) => ({
        id: n * 1000 + i,
        body: "b",
        user: { login: "u", type: "Bot" },
        author_association: "NONE",
      }));
    const github = new GitHubClient(
      "o/r",
      "t",
      fakeFetch(
        {
          "GET /issues/1/comments?per_page=100&page=1": page(1, 100),
          "GET /issues/1/comments?per_page=100&page=2": page(2, 3),
        },
        [],
      ),
    );
    expect(await github.listComments(1)).toHaveLength(103);
  });

  it("writes one commit through the Git data API, then the ref", async () => {
    const calls: Call[] = [];
    const github = new GitHubClient(
      "o/r",
      "t",
      fakeFetch(
        {
          "GET /git/commits/base": { tree: { sha: "basetree" } },
          "POST /git/blobs": { sha: "blob1" },
          "POST /git/trees": { sha: "tree1" },
          "POST /git/commits": { sha: "commit1" },
          "POST /git/refs": { ref: "refs/heads/agent/issue-3" },
        },
        calls,
      ),
    );
    const changeset: Changeset = {
      totalChangedLines: 3,
      files: [
        {
          path: "a.ts",
          action: "create",
          mode: "100644",
          content: "x\n",
          added: 1,
          removed: 0,
        },
        {
          path: "b.ts",
          action: "delete",
          mode: "100755",
          added: 0,
          removed: 2,
        },
      ],
    };
    const sha = await github.createBranchWithCommit({
      branch: "agent/issue-3",
      baseSha: "base",
      message: "fix: x y z",
      changeset,
    });
    expect(sha).toBe("commit1");
    expect(
      calls.map((c) => `${c.method} ${c.url.split("/repos/o/r")[1]}`),
    ).toEqual([
      "GET /git/commits/base",
      "POST /git/blobs",
      "POST /git/trees",
      "POST /git/commits",
      "POST /git/refs",
    ]);
    expect(calls[2]?.body).toEqual({
      base_tree: "basetree",
      tree: [
        { path: "a.ts", mode: "100644", type: "blob", sha: "blob1" },
        { path: "b.ts", mode: "100755", type: "blob", sha: null },
      ],
    });
    expect(calls[3]?.body).toMatchObject({ parents: ["base"], tree: "tree1" });
  });

  it("opens the PR ready for review (not a draft)", async () => {
    const calls: Call[] = [];
    const github = new GitHubClient(
      "o/r",
      "t",
      fakeFetch(
        {
          "POST /pulls": {
            number: 9,
            html_url: "https://github.com/o/r/pull/9",
          },
        },
        calls,
      ),
    );
    expect(
      await github.createPullRequest({
        title: "t",
        head: "h",
        base: "main",
        body: "b",
      }),
    ).toEqual({ number: 9, url: "https://github.com/o/r/pull/9" });
    expect(calls[0]?.body).toMatchObject({
      draft: false,
      head: "h",
      base: "main",
    });
  });

  it("has no way to create an issue (CA12)", () => {
    expect(
      Object.getOwnPropertyNames(GitHubClient.prototype).some((n) =>
        /createIssue/i.test(n),
      ),
    ).toBe(false);
  });
});
