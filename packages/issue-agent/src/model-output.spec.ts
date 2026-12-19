import { describe, expect, it } from "vitest";
import {
  extractJson,
  parseImplementation,
  parseSelection,
} from "./model-output.js";

describe("extractJson", () => {
  it("reads plain JSON, fenced JSON and JSON inside prose", () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
    expect(extractJson('Here:\n```json\n{"a":2}\n```\nDone')).toEqual({ a: 2 });
    expect(extractJson('Sure! {"a":3} hope it helps')).toEqual({ a: 3 });
  });

  it("returns null for anything else", () => {
    expect(extractJson("no json here")).toBeNull();
    expect(extractJson("[1,2]")).toBeNull();
    expect(extractJson("{broken")).toBeNull();
  });
});

describe("parseSelection", () => {
  it("accepts a continue decision and drops duplicates", () => {
    const result = parseSelection(
      '{"decision":"continue","files":["a.ts","a.ts","b.ts"]}',
    );
    expect(result).toEqual({
      ok: true,
      value: { decision: "continue", files: ["a.ts", "b.ts"] },
    });
  });

  it("caps the number of files", () => {
    const files = Array.from({ length: 40 }, (_, i) => `f${i}.ts`);
    const result = parseSelection(
      JSON.stringify({ decision: "continue", files }),
    );
    expect(
      result.ok && result.value.decision === "continue" && result.value.files,
    ).toHaveLength(15);
  });

  it("accepts a decline with questions", () => {
    const result = parseSelection(
      '{"decision":"decline","reason":"Too vague","questions":["Which endpoint?"]}',
    );
    expect(result).toEqual({
      ok: true,
      value: {
        decision: "decline",
        reason: "Too vague",
        questions: ["Which endpoint?"],
      },
    });
  });

  it.each([
    "nothing",
    '{"decision":"continue","files":[]}',
    '{"decision":"continue","files":[1]}',
    '{"decision":"maybe"}',
    '{"decision":"decline"}',
  ])("rejects %s", (text) => {
    expect(parseSelection(text).ok).toBe(false);
  });
});

describe("parseImplementation", () => {
  const valid = {
    decision: "implement",
    title: "fix(api): handle empty name",
    prSummary: "Returns 400 for an empty name.",
    files: [
      { path: "a.ts", action: "replace", content: "x\n" },
      { path: "b.ts", action: "create", content: "y\n" },
      { path: "c.ts", action: "delete" },
    ],
  };

  it("accepts a complete proposal", () => {
    const result = parseImplementation(JSON.stringify(valid));
    expect(result.ok).toBe(true);
    if (result.ok && result.value.decision === "implement")
      expect(result.value.files).toHaveLength(3);
  });

  it("accepts a decline", () => {
    expect(
      parseImplementation(
        '{"decision":"decline","reason":"Out of scope","questions":[]}',
      ).ok,
    ).toBe(true);
  });

  it.each([
    [{ ...valid, files: [] }],
    [{ ...valid, title: "" }],
    [{ ...valid, prSummary: " " }],
    [{ ...valid, files: [{ path: "a.ts", action: "rename", content: "" }] }],
    [{ ...valid, files: [{ path: "a.ts", action: "replace" }] }],
    [{ ...valid, files: [{ action: "delete" }] }],
  ])("rejects an invalid proposal %#", (data) => {
    expect(parseImplementation(JSON.stringify(data)).ok).toBe(false);
  });
});
