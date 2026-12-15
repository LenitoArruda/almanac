import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/client";
import {
  describeLimitError,
  describeRunError,
  describeTokens,
} from "./run-limits";

const httpError = (status: number, fieldErrors: Record<string, string> = {}) =>
  new ApiError({ status, kind: "http", message: "x", fieldErrors });

describe("describeTokens", () => {
  it("sums input and output and marks an estimate", () => {
    expect(
      describeTokens({
        inputTokens: 1000,
        outputTokens: 234,
        tokensEstimated: false,
      }),
    ).toEqual({
      label: "1,234 tokens",
      title: "Input 1,000 · Output 234",
    });
    expect(
      describeTokens({ inputTokens: 5, outputTokens: 5, tokensEstimated: true })
        ?.label,
    ).toBe("10 tokens (est.)");
  });

  it("is empty for runs recorded before the limits existed", () => {
    expect(describeTokens({})).toBeNull();
    expect(
      describeTokens({ inputTokens: null, outputTokens: null }),
    ).toBeNull();
  });
});

describe("describeRunError", () => {
  it("explains the limits that end a run and leaves other errors alone", () => {
    expect(describeRunError("token budget reached")).toMatch(/token budget/);
    expect(describeRunError("time limit reached")).toMatch(
      /maximum execution time/,
    );
    expect(describeRunError("something else")).toBe("something else");
    expect(describeRunError(null)).toBe("The run failed.");
  });
});

describe("describeLimitError", () => {
  it("maps 429, 413 and 400 (input or history) to plain messages", () => {
    expect(describeLimitError(httpError(429))).toMatch(/Too many runs/);
    expect(describeLimitError(httpError(413))).toMatch(/too large/);
    expect(describeLimitError(httpError(400, { input: "..." }))).toMatch(
      /message is too long/,
    );
    expect(
      describeLimitError(httpError(400, { "history.2.content": "..." })),
    ).toMatch(/conversation is too long/);
  });

  it("ignores every other error", () => {
    expect(describeLimitError(httpError(400, { name: "bad" }))).toBeNull();
    expect(describeLimitError(httpError(502))).toBeNull();
    expect(describeLimitError(new Error("x"))).toBeNull();
  });
});
