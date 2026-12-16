import type {
  ChangedFile,
  CommitInfo,
  IssueInfo,
  PullRequestInfo,
} from "./types.js";
import type { CommentClient, IssueComment } from "./upsert.js";

type FetchFn = typeof fetch;

/** A failed GitHub API call; `status` lets callers tell a validation error (422) from the rest. */
export class GitHubApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "GitHubApiError";
  }
}

export interface PullReview {
  id: number;
  body: string;
  authorLogin: string;
  state: string;
}

export interface PullReviewComment {
  id: number;
  body: string;
  htmlUrl: string;
  path: string;
}

/** A review is created with all of its inline comments in one atomic call. */
export interface NewPullReview {
  commitId: string;
  body: string;
  event: "COMMENT" | "APPROVE" | "REQUEST_CHANGES";
  comments: { path: string; line: number; side: "RIGHT"; body: string }[];
}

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

/** Minimal GitHub REST client on top of fetch (no dependency). */
export class GitHubClient implements CommentClient {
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
          "User-Agent": "almanac-pr-qa",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
    );
    if (!response.ok) {
      throw new GitHubApiError(
        `GitHub API ${method} ${path} failed with status ${response.status}`,
        response.status,
      );
    }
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

  async getPullRequest(number: number): Promise<PullRequestInfo> {
    const raw = rec(await this.request("GET", `/pulls/${number}`));
    const head = rec(raw["head"]);
    const base = rec(raw["base"]);
    const headRepo = rec(head["repo"])["full_name"];
    return {
      number,
      title: str(raw["title"]),
      body: str(raw["body"]),
      draft: raw["draft"] === true,
      state: str(raw["state"]),
      headSha: str(head["sha"]),
      headRepo: typeof headRepo === "string" ? headRepo : null,
      baseRepo: str(rec(base["repo"])["full_name"]) || this.repo,
      baseRef: str(base["ref"]),
      author: str(rec(raw["user"])["login"]),
    };
  }

  async listFiles(number: number): Promise<ChangedFile[]> {
    return (await this.paginate(`/pulls/${number}/files`)).map((file) => ({
      filename: str(file["filename"]),
      status: str(file["status"]),
      additions: num(file["additions"]),
      deletions: num(file["deletions"]),
      patch: typeof file["patch"] === "string" ? file["patch"] : undefined,
    }));
  }

  async listCommits(number: number): Promise<CommitInfo[]> {
    return (await this.paginate(`/pulls/${number}/commits`)).map((commit) => ({
      sha: str(commit["sha"]),
      message: str(rec(commit["commit"])["message"]),
    }));
  }

  async getIssue(number: number): Promise<IssueInfo | null> {
    try {
      const raw = rec(await this.request("GET", `/issues/${number}`));
      return { number, title: str(raw["title"]), body: str(raw["body"]) };
    } catch {
      return null;
    }
  }

  async listReviews(number: number): Promise<PullReview[]> {
    return (await this.paginate(`/pulls/${number}/reviews`)).map((raw) => ({
      id: num(raw["id"]),
      body: str(raw["body"]),
      authorLogin: str(rec(raw["user"])["login"]),
      state: str(raw["state"]),
    }));
  }

  async createReview(
    number: number,
    review: NewPullReview,
  ): Promise<PullReview> {
    const raw = rec(
      await this.request("POST", `/pulls/${number}/reviews`, {
        commit_id: review.commitId,
        body: review.body,
        event: review.event,
        comments: review.comments,
      }),
    );
    return {
      id: num(raw["id"]),
      body: str(raw["body"]),
      authorLogin: str(rec(raw["user"])["login"]),
      state: str(raw["state"]),
    };
  }

  async listReviewComments(
    number: number,
    reviewId: number,
  ): Promise<PullReviewComment[]> {
    return (
      await this.paginate(`/pulls/${number}/reviews/${reviewId}/comments`)
    ).map((raw) => ({
      id: num(raw["id"]),
      body: str(raw["body"]),
      htmlUrl: str(raw["html_url"]),
      path: str(raw["path"]),
    }));
  }

  async updateReviewBody(
    number: number,
    reviewId: number,
    body: string,
  ): Promise<void> {
    await this.request("PUT", `/pulls/${number}/reviews/${reviewId}`, { body });
  }

  async listComments(number: number): Promise<IssueComment[]> {
    return (await this.paginate(`/issues/${number}/comments`)).map(toComment);
  }

  async createComment(number: number, body: string): Promise<IssueComment> {
    return toComment(
      rec(await this.request("POST", `/issues/${number}/comments`, { body })),
    );
  }

  async updateComment(commentId: number, body: string): Promise<IssueComment> {
    return toComment(
      rec(
        await this.request("PATCH", `/issues/comments/${commentId}`, { body }),
      ),
    );
  }
}

function toComment(raw: RawRecord): IssueComment {
  return {
    id: num(raw["id"]),
    body: str(raw["body"]),
    authorLogin: str(rec(raw["user"])["login"]),
  };
}
