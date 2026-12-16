import { describe, expect, it } from "vitest";
import { countLineChanges, countLines, matchLineEndings } from "./diff.js";

describe("countLineChanges", () => {
  it("counts a replaced line as one added and one removed", () => {
    expect(countLineChanges("a\nb\nc\n", "a\nB\nc\n")).toEqual({
      added: 1,
      removed: 1,
    });
  });

  it("counts insertions and deletions", () => {
    expect(countLineChanges("a\nc\n", "a\nb\nc\n")).toEqual({
      added: 1,
      removed: 0,
    });
    expect(countLineChanges("a\nb\nc\n", "a\nc\n")).toEqual({
      added: 0,
      removed: 1,
    });
  });

  it("ignores line endings and returns zero for equal texts", () => {
    expect(countLineChanges("a\r\nb\r\n", "a\nb\n")).toEqual({
      added: 0,
      removed: 0,
    });
  });

  it("handles an empty side", () => {
    expect(countLineChanges("", "a\nb\n")).toEqual({ added: 2, removed: 0 });
    expect(countLineChanges("a\nb\n", "")).toEqual({ added: 0, removed: 2 });
  });

  it("measures the real diff, not the size of the rewritten file", () => {
    const old =
      Array.from({ length: 400 }, (_, i) => `line ${i}`).join("\n") + "\n";
    const next = old.replace("line 200\n", "line 200 changed\n");
    expect(countLineChanges(old, next)).toEqual({ added: 1, removed: 1 });
  });

  it("falls back to the upper bound on huge middles", () => {
    const a = Array.from({ length: 5000 }, (_, i) => `a${i}`).join("\n");
    const b = Array.from({ length: 5000 }, (_, i) => `b${i}`).join("\n");
    expect(countLineChanges(a, b)).toEqual({ added: 5000, removed: 5000 });
  });
});

describe("helpers", () => {
  it("counts lines of a file", () => {
    expect(countLines("")).toBe(0);
    expect(countLines("a\nb\n")).toBe(2);
    expect(countLines("a\nb")).toBe(2);
  });

  it("keeps the line-ending style of the reference", () => {
    expect(matchLineEndings("a\r\nb\r\n", "x\ny\n")).toBe("x\r\ny\r\n");
    expect(matchLineEndings("a\nb\n", "x\r\ny\r\n")).toBe("x\ny\n");
  });
});
