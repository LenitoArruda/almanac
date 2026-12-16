import {
  GitHubApiError,
  type NewPullReview,
  type PullReview,
  type PullReviewComment,
} from "../github.js";
import type { ChangedFile, PullRequestInfo } from "../types.js";
import type { IssueComment } from "../upsert.js";
import { REVIEW_BOT_LOGIN } from "./eligibility.js";
import type { ReviewClient } from "./publish.js";
import { selectScope, type ReviewScope } from "./scope.js";

export const SAMPLE_PATCH = [
  "@@ -1,4 +1,5 @@",
  ' import a from "a";',
  "-const x = 1;",
  "+const x = 2;",
  "+const y = 3;",
  " export {};",
  "@@ -20,2 +21,3 @@",
  " ctx",
  "+added",
  " end",
].join("\n");

/** Valid anchors of SAMPLE_PATCH: 1 ctx, 2 and 3 added, 4 ctx, 21 ctx, 22 added, 23 ctx. */
export const SAMPLE_LINES = [1, 2, 3, 4, 21, 22, 23];

export function file(
  filename: string,
  overrides: Partial<ChangedFile> = {},
): ChangedFile {
  return {
    filename,
    status: "modified",
    additions: 3,
    deletions: 1,
    patch: SAMPLE_PATCH,
    ...overrides,
  };
}

export function sampleScope(...names: string[]): ReviewScope {
  return selectScope(
    (names.length > 0 ? names : ["src/a.ts"]).map((n) => file(n)),
  );
}

export function pr(overrides: Partial<PullRequestInfo> = {}): PullRequestInfo {
  return {
    number: 7,
    title: "feat: add thing",
    body: "Adds the thing described in the issue.",
    draft: false,
    state: "open",
    headSha: "abcdef1234567890abcdef1234567890abcdef12",
    headRepo: "owner/repo",
    baseRepo: "owner/repo",
    baseRef: "main",
    author: "dev",
    ...overrides,
  };
}

export interface FakeState {
  reviews: PullReview[];
  comments: IssueComment[];
  reviewComments: Map<number, PullReviewComment[]>;
  created: NewPullReview[];
  updatedBodies: { id: number; body: string }[];
  calls: string[];
}

/** In-memory GitHub: records every write and can refuse a review creation by attempt. */
export function fakeClient(
  options: {
    files?: ChangedFile[];
    pr?: PullRequestInfo;
    reviews?: PullReview[];
    comments?: IssueComment[];
    /** Return an error to refuse the Nth (0-based) createReview call. */
    refuse?: (attempt: number, review: NewPullReview) => Error | undefined;
    failUpdateBody?: boolean;
  } = {},
): { client: ReviewClient; state: FakeState } {
  const state: FakeState = {
    reviews: [...(options.reviews ?? [])],
    comments: [...(options.comments ?? [])],
    reviewComments: new Map(),
    created: [],
    updatedBodies: [],
    calls: [],
  };
  let attempt = 0;
  let nextId = 500;
  const client: ReviewClient = {
    async getPullRequest() {
      return options.pr ?? pr();
    },
    async listFiles() {
      return options.files ?? [file("src/a.ts")];
    },
    async listCommits() {
      return [{ sha: "1234567890abcdef", message: "feat: add thing" }];
    },
    async listReviews() {
      state.calls.push("listReviews");
      return state.reviews;
    },
    async createReview(_n, review) {
      state.calls.push(
        `createReview:${review.event}:${review.comments.length}`,
      );
      const refusal = options.refuse?.(attempt++, review);
      if (refusal) throw refusal;
      state.created.push(review);
      const created: PullReview = {
        id: nextId++,
        body: review.body,
        authorLogin: REVIEW_BOT_LOGIN,
        state: review.event,
      };
      state.reviews.push(created);
      state.reviewComments.set(
        created.id,
        review.comments.map((comment, index) => ({
          id: 9000 + index,
          body: comment.body,
          htmlUrl: `https://example.test/pull/7#discussion_r${9000 + index}`,
          path: comment.path,
        })),
      );
      return created;
    },
    async listReviewComments(_n, reviewId) {
      state.calls.push("listReviewComments");
      return state.reviewComments.get(reviewId) ?? [];
    },
    async updateReviewBody(_n, reviewId, body) {
      state.calls.push("updateReviewBody");
      if (options.failUpdateBody) throw new GitHubApiError("boom", 500);
      state.updatedBodies.push({ id: reviewId, body });
    },
    async listComments() {
      return state.comments;
    },
    async createComment(_n, body) {
      state.calls.push("createComment");
      const comment = {
        id: 700 + state.comments.length,
        body,
        authorLogin: REVIEW_BOT_LOGIN,
      };
      state.comments.push(comment);
      return comment;
    },
    async updateComment(id, body) {
      state.calls.push("updateComment");
      const comment = state.comments.find((c) => c.id === id) as IssueComment;
      comment.body = body;
      return comment;
    },
  };
  return { client, state };
}

export const validation = (): GitHubApiError =>
  new GitHubApiError("Unprocessable", 422);

/** Key-shaped strings built at runtime: no secret-looking literal lives in the repository. */
export const fakeOpenAiKey = (): string =>
  ["sk", "proj", "AbCdEfGhIjKlMnOpQrStUvWx"].join("-");
