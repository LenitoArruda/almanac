import { describe, expect, it } from "vitest";
import { MARKER } from "./comment.js";
import {
  BOT_LOGIN,
  upsertQaComment,
  type CommentClient,
  type IssueComment,
} from "./upsert.js";

function fakeClient(initial: IssueComment[] = []) {
  const comments = [...initial];
  let nextId = 100;
  const calls: string[] = [];
  const client: CommentClient = {
    async listComments() {
      calls.push("list");
      return comments;
    },
    async createComment(_pr, body) {
      calls.push("create");
      const comment = { id: nextId++, body, authorLogin: BOT_LOGIN };
      comments.push(comment);
      return comment;
    },
    async updateComment(id, body) {
      calls.push("update");
      const comment = comments.find((c) => c.id === id) as IssueComment;
      comment.body = body;
      return comment;
    },
  };
  return { client, comments, calls };
}

describe("upsertQaComment (CA9)", () => {
  it("creates the comment when none exists", async () => {
    const { client, comments } = fakeClient();
    const result = await upsertQaComment(client, 7, `${MARKER}\nfirst`);
    expect(result.action).toBe("created");
    expect(comments).toHaveLength(1);
  });

  it("updates instead of duplicating on a new run", async () => {
    const { client, comments } = fakeClient();
    await upsertQaComment(client, 7, `${MARKER}\nfirst`);
    const second = await upsertQaComment(client, 7, `${MARKER}\nsecond`);
    expect(second.action).toBe("updated");
    expect(comments).toHaveLength(1);
    expect(comments[0]?.body).toContain("second");
  });

  it("ignores marker comments written by other users and unrelated comments", async () => {
    const { client, comments } = fakeClient([
      { id: 1, body: `${MARKER}\nspoof`, authorLogin: "mallory" },
      { id: 2, body: "LGTM", authorLogin: BOT_LOGIN },
    ]);
    const result = await upsertQaComment(client, 7, `${MARKER}\nreal`);
    expect(result.action).toBe("created");
    expect(comments[0]?.body).toContain("spoof");
  });

  it("writes only through create or update (CA10) and updates the first match", async () => {
    const { client, calls } = fakeClient([
      { id: 5, body: `${MARKER}\nold`, authorLogin: BOT_LOGIN },
      { id: 6, body: `${MARKER}\nolder duplicate`, authorLogin: BOT_LOGIN },
    ]);
    const result = await upsertQaComment(client, 7, `${MARKER}\nnew`);
    expect(result).toEqual({ action: "updated", commentId: 5 });
    expect(calls).toEqual(["list", "update"]);
  });
});
