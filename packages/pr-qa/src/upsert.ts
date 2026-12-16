import { MARKER } from "./comment.js";

export interface IssueComment {
  id: number;
  body: string;
  authorLogin: string;
}

/** The only GitHub writes of the QA: create or update one comment (spec 023 CA10). */
export interface CommentClient {
  listComments(prNumber: number): Promise<IssueComment[]>;
  createComment(prNumber: number, body: string): Promise<IssueComment>;
  updateComment(commentId: number, body: string): Promise<IssueComment>;
}

export const BOT_LOGIN = "github-actions[bot]";

export interface UpsertResult {
  action: "created" | "updated";
  commentId: number;
}

/**
 * Updates the existing QA comment instead of creating another one (CA9). Only comments that carry
 * the marker and were written by the bot count, so a user cannot hijack or block the update.
 */
export async function upsertQaComment(
  client: CommentClient,
  prNumber: number,
  body: string,
  botLogin: string = BOT_LOGIN,
): Promise<UpsertResult> {
  const comments = await client.listComments(prNumber);
  const existing = comments.find(
    (comment) =>
      comment.authorLogin === botLogin && comment.body.includes(MARKER),
  );
  if (existing) {
    await client.updateComment(existing.id, body);
    return { action: "updated", commentId: existing.id };
  }
  const created = await client.createComment(prNumber, body);
  return { action: "created", commentId: created.id };
}
