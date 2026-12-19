import {
  GitHubApiError,
  type NewPullReview,
  type PullReview,
  type PullReviewComment,
} from "../github.js";
import type { ChangedFile, CommitInfo, PullRequestInfo } from "../types.js";
import type { CommentClient } from "../upsert.js";
import { hasPublishedReview, REVIEW_BOT_LOGIN } from "./eligibility.js";
import { computeReviewVerdict, planReview } from "./findings.js";
import {
  renderFailureNotice,
  renderInlineComment,
  renderResolvedNotice,
  renderReviewBody,
  type FailureNoticeInput,
} from "./render.js";
import type { ReviewScope } from "./scope.js";
import {
  FAILURE_MARKER,
  INLINE_MARKER_PREFIX,
  type ReviewFinding,
  type ReviewVerdict,
} from "./types.js";

/** The GitHub operations of the review; the REST client implements it, tests fake it. */
export interface ReviewClient extends CommentClient {
  getPullRequest(prNumber: number): Promise<PullRequestInfo>;
  listFiles(prNumber: number): Promise<ChangedFile[]>;
  listCommits(prNumber: number): Promise<CommitInfo[]>;
  listReviews(prNumber: number): Promise<PullReview[]>;
  createReview(prNumber: number, review: NewPullReview): Promise<PullReview>;
  listReviewComments(
    prNumber: number,
    reviewId: number,
  ): Promise<PullReviewComment[]>;
  updateReviewBody(
    prNumber: number,
    reviewId: number,
    body: string,
  ): Promise<void>;
}

export interface PublishInput {
  prNumber: number;
  commitSha: string;
  summary: string;
  findings: readonly ReviewFinding[];
  scope: ReviewScope;
  now: Date;
  runUrl?: string;
  /** Try APPROVE / REQUEST_CHANGES before falling back to COMMENT (CA6, opt-in). */
  formalState?: boolean;
  /** Secret filter applied to every text that is published. */
  redact?: (text: string) => string;
}

export type PublishResult =
  | { action: "skipped"; reason: "already_reviewed" }
  | {
      action: "published";
      verdict: ReviewVerdict;
      event: NewPullReview["event"];
      reviewId: number;
      inlineCount: number;
      /** The inline comments were refused and every finding went to the body. */
      inlineFailed: boolean;
    };

const identity = (text: string): string => text;

function isValidation(error: unknown): boolean {
  return error instanceof GitHubApiError && error.status === 422;
}

/**
 * Creates the single review of the PR (CA3-CA6, CA9). The review is one atomic call, so a failure
 * leaves nothing behind (CA11). Fallbacks only on 422: formal state refused, then inline
 * comments refused (their findings move to the body, the verdict does not change).
 */
export async function publishReview(
  client: ReviewClient,
  input: PublishInput,
): Promise<PublishResult> {
  const redact = input.redact ?? identity;
  if (hasPublishedReview(await client.listReviews(input.prNumber)))
    return { action: "skipped", reason: "already_reviewed" };

  const plan = planReview(input.findings, input.scope);
  const verdict = computeReviewVerdict(plan.all);
  const formalEvent: NewPullReview["event"] =
    verdict === "Approved" ? "APPROVE" : "REQUEST_CHANGES";

  const attempts: { event: NewPullReview["event"]; withInline: boolean }[] = [];
  if (input.formalState)
    attempts.push({ event: formalEvent, withInline: true });
  attempts.push({ event: "COMMENT", withInline: true });
  if (plan.inline.length > 0)
    attempts.push({ event: "COMMENT", withInline: false });

  const bodyFor = (
    inlineFailed: boolean,
    inlineLinks?: ReadonlyMap<number, string>,
  ) =>
    redact(
      renderReviewBody({
        verdict,
        summary: input.summary,
        plan,
        scope: input.scope,
        commitSha: input.commitSha,
        now: input.now,
        runUrl: input.runUrl,
        inlineLinks,
        inlineFailed,
      }),
    );

  let lastError: unknown;
  for (const attempt of attempts) {
    const inlineFailed = !attempt.withInline && plan.inline.length > 0;
    const comments = attempt.withInline
      ? plan.inline.map((finding, index) => ({
          path: finding.file,
          line: finding.line,
          side: "RIGHT" as const,
          body: redact(renderInlineComment(finding, index)),
        }))
      : [];
    try {
      const created = await client.createReview(input.prNumber, {
        commitId: input.commitSha,
        body: bodyFor(inlineFailed),
        event: attempt.event,
        comments,
      });
      if (comments.length > 0)
        await addInlineLinks(client, input.prNumber, created.id, (links) =>
          bodyFor(false, links),
        );
      await resolveFailureNotice(client, input.prNumber, input.now);
      return {
        action: "published",
        verdict,
        event: attempt.event,
        reviewId: created.id,
        inlineCount: comments.length,
        inlineFailed,
      };
    } catch (error) {
      if (!isValidation(error)) throw error;
      lastError = error;
    }
  }
  throw lastError;
}

/** Second phase of CA4: the links exist only after the review, so the body is rewritten. */
async function addInlineLinks(
  client: ReviewClient,
  prNumber: number,
  reviewId: number,
  rebuild: (links: Map<number, string>) => string,
): Promise<void> {
  try {
    const links = new Map<number, string>();
    for (const comment of await client.listReviewComments(prNumber, reviewId)) {
      const start = comment.body.indexOf(INLINE_MARKER_PREFIX);
      if (start === -1) continue;
      const index = Number.parseInt(
        comment.body.slice(start + INLINE_MARKER_PREFIX.length),
        10,
      );
      if (Number.isInteger(index) && comment.htmlUrl)
        links.set(index, comment.htmlUrl);
    }
    if (links.size > 0)
      await client.updateReviewBody(prNumber, reviewId, rebuild(links));
  } catch {
    // Best effort: the review and its verdict are already published; links are a convenience.
  }
}

async function findBotComment(
  client: CommentClient,
  prNumber: number,
  marker: string,
) {
  const comments = await client.listComments(prNumber);
  return comments.find(
    (comment) =>
      comment.authorLogin === REVIEW_BOT_LOGIN && comment.body.includes(marker),
  );
}

async function resolveFailureNotice(
  client: ReviewClient,
  prNumber: number,
  now: Date,
): Promise<void> {
  try {
    const notice = await findBotComment(client, prNumber, FAILURE_MARKER);
    if (notice)
      await client.updateComment(notice.id, renderResolvedNotice(now));
  } catch {
    // Best effort: a stale notice is a nuisance, not a wrong verdict.
  }
}

/** CA11: one short notice per PR (updated, not duplicated); never next to a published review. */
export async function publishFailureNotice(
  client: ReviewClient,
  prNumber: number,
  input: FailureNoticeInput & { redact?: (text: string) => string },
): Promise<"created" | "updated" | "skipped"> {
  if (hasPublishedReview(await client.listReviews(prNumber))) return "skipped";
  const body = (input.redact ?? identity)(renderFailureNotice(input));
  const existing = await findBotComment(client, prNumber, FAILURE_MARKER);
  if (existing) {
    await client.updateComment(existing.id, body);
    return "updated";
  }
  await client.createComment(prNumber, body);
  return "created";
}
