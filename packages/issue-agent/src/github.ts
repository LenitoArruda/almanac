import type {
  Changeset,
  CollaboratorPermission,
  IssueComment,
  IssueInfo,
  OpenPullRequest,
} from "./types.js";

type FetchFn = typeof fetch;

interface RawRecord {
  [key: string]: unknown;
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function num(value: unknown): number {
  return typeof value === "number" ? value : 0;
}

function rec(value: unknown): RawRecord {
  return value && typeof value === "object" ? (value as RawRecord) : {};
}

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "GitHubError";
  }
}

/**
 * Minimal GitHub REST client on top of fetch (no dependency). It has no method that creates an
 * issue: the agent never creates issues (spec 021 CA12).
 */
export class GitHubClient {
  constructor(
    private readonly repo: string,
    private readonly token: string,
    private readonly fetchFn: FetchFn = fetch,
    private readonly apiUrl = "https://api.github.com",
  ) {}

  private async request(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<unknown> {
    const response = await this.fetchFn(
      `${this.apiUrl}/repos/${this.repo}${path}`,
      {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
          "User-Agent": "almanac-issue-agent",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
    );
    if (!response.ok)
      throw new GitHubError(
        `GitHub API ${method} ${path} failed with status ${response.status}`,
        response.status,
      );
    return response.status === 204 ? null : await response.json();
  }

  private async paginate(path: string): Promise<RawRecord[]> {
    const all: RawRecord[] = [];
    for (let page = 1; page <= 30; page++) {
      const separator = path.includes("?") ? "&" : "?";
      const data = await this.request(
        "GET",
        `${path}${separator}per_page=100&page=${page}`,
      );
      if (!Array.isArray(data)) break;
      all.push(...data.map(rec));
      if (data.length < 100) break;
    }
    return all;
  }

  async getIssue(number: number): Promise<IssueInfo> {
    const raw = rec(await this.request("GET", `/issues/${number}`));
    const labels = Array.isArray(raw["labels"]) ? raw["labels"] : [];
    return {
      number,
      title: str(raw["title"]),
      body: str(raw["body"]),
      state: str(raw["state"]),
      isPullRequest:
        raw["pull_request"] !== undefined && raw["pull_request"] !== null,
      authorLogin: str(rec(raw["user"])["login"]),
      labels: labels.map((label) =>
        typeof label === "string" ? label : str(rec(label)["name"]),
      ),
    };
  }

  /** `null` when the user is not a collaborator. Any other error is thrown (fail closed). */
  async getCollaboratorPermission(
    login: string,
  ): Promise<CollaboratorPermission | null> {
    try {
      const raw = rec(
        await this.request(
          "GET",
          `/collaborators/${encodeURIComponent(login)}/permission`,
        ),
      );
      return {
        permission: str(raw["permission"]),
        roleName: str(raw["role_name"]),
      };
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return null;
      throw error;
    }
  }

  async listComments(number: number): Promise<IssueComment[]> {
    return (await this.paginate(`/issues/${number}/comments`)).map((c) => ({
      id: num(c["id"]),
      body: str(c["body"]),
      authorLogin: str(rec(c["user"])["login"]),
      authorType: str(rec(c["user"])["type"]),
      authorAssociation: str(c["author_association"]),
    }));
  }

  async listOpenPullRequests(): Promise<OpenPullRequest[]> {
    return (await this.paginate("/pulls?state=open")).map((pr) => ({
      number: num(pr["number"]),
      headRef: str(rec(pr["head"])["ref"]),
      headRepo: str(rec(rec(pr["head"])["repo"])["full_name"]) || null,
      baseRepo: str(rec(rec(pr["base"])["repo"])["full_name"]) || this.repo,
    }));
  }

  /** Branch names that start with the prefix, e.g. `agent/issue-7` also matches `agent/issue-70`. */
  async listBranches(prefix: string): Promise<string[]> {
    const data = await this.request(
      "GET",
      `/git/matching-refs/heads/${prefix}`,
    );
    if (!Array.isArray(data)) return [];
    return data
      .map((entry) => str(rec(entry)["ref"]).replace(/^refs\/heads\//, ""))
      .filter((name) => name !== "");
  }

  async getDefaultBranch(): Promise<string> {
    return str(rec(await this.request("GET", ""))["default_branch"]);
  }

  async createComment(number: number, body: string): Promise<number> {
    return num(
      rec(await this.request("POST", `/issues/${number}/comments`, { body }))[
        "id"
      ],
    );
  }

  /**
   * Writes the changeset as ONE commit on a new branch through the Git data API (blobs, tree,
   * commit, ref): no git push, no credential on a command line, no hooks, nothing executed.
   */
  async createBranchWithCommit(options: {
    branch: string;
    baseSha: string;
    message: string;
    changeset: Changeset;
  }): Promise<string> {
    const baseCommit = rec(
      await this.request("GET", `/git/commits/${options.baseSha}`),
    );
    const baseTree = str(rec(baseCommit["tree"])["sha"]);
    const entries: Array<{
      path: string;
      mode: string;
      type: "blob";
      sha: string | null;
    }> = [];
    for (const file of options.changeset.files) {
      if (file.action === "delete") {
        entries.push({
          path: file.path,
          mode: file.mode,
          type: "blob",
          sha: null,
        });
        continue;
      }
      const blob = rec(
        await this.request("POST", "/git/blobs", {
          content: file.content ?? "",
          encoding: "utf-8",
        }),
      );
      entries.push({
        path: file.path,
        mode: file.mode,
        type: "blob",
        sha: str(blob["sha"]),
      });
    }
    const tree = rec(
      await this.request("POST", "/git/trees", {
        base_tree: baseTree,
        tree: entries,
      }),
    );
    const commit = rec(
      await this.request("POST", "/git/commits", {
        message: options.message,
        tree: str(tree["sha"]),
        parents: [options.baseSha],
      }),
    );
    const commitSha = str(commit["sha"]);
    await this.request("POST", "/git/refs", {
      ref: `refs/heads/${options.branch}`,
      sha: commitSha,
    });
    return commitSha;
  }

  async deleteBranch(branch: string): Promise<void> {
    await this.request("DELETE", `/git/refs/heads/${branch}`);
  }

  /** Ready for review (not a draft). */
  async createPullRequest(options: {
    title: string;
    head: string;
    base: string;
    body: string;
  }): Promise<{ number: number; url: string }> {
    const raw = rec(
      await this.request("POST", "/pulls", { ...options, draft: false }),
    );
    return { number: num(raw["number"]), url: str(raw["html_url"]) };
  }
}
