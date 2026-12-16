import { describe, expect, it } from "vitest";
import { DEFAULT_SCOPE_LIMITS, selectScope } from "./scope.js";
import { SAMPLE_LINES, file } from "./test-helpers.js";

describe("selectScope (CA2)", () => {
  it("reviews everything inside the limits and is not partial", () => {
    const scope = selectScope([file("a.ts"), file("b.ts")]);
    expect(scope.reviewed.map((f) => f.filename)).toEqual(["a.ts", "b.ts"]);
    expect(scope.partial).toBe(false);
    expect(scope.reviewed[0]?.validLines).toEqual(SAMPLE_LINES);
  });

  it("stops at 30 files and declares the rest", () => {
    const files = Array.from({ length: 33 }, (_, i) => file(`f${i}.ts`));
    const scope = selectScope(files);
    expect(scope.reviewed).toHaveLength(30);
    expect(scope.excluded).toEqual([
      { filename: "f30.ts", reason: "file_limit" },
      { filename: "f31.ts", reason: "file_limit" },
      { filename: "f32.ts", reason: "file_limit" },
    ]);
    expect(scope.partial).toBe(true);
  });

  it("excludes a file that would pass 2000 changed lines but keeps smaller ones", () => {
    const scope = selectScope([
      file("a.ts", { additions: 1500, deletions: 400 }),
      file("big.ts", { additions: 200, deletions: 0 }),
      file("small.ts", { additions: 50, deletions: 0 }),
    ]);
    expect(scope.reviewed.map((f) => f.filename)).toEqual(["a.ts", "small.ts"]);
    expect(scope.excluded).toEqual([
      { filename: "big.ts", reason: "line_limit" },
    ]);
  });

  it("excludes lock files and files without a text patch", () => {
    const scope = selectScope([
      file("bun.lock"),
      file("logo.png", { patch: undefined }),
      file("ok.ts"),
    ]);
    expect(scope.reviewed.map((f) => f.filename)).toEqual(["ok.ts"]);
    expect(scope.excluded).toEqual([
      { filename: "bun.lock", reason: "generated" },
      { filename: "logo.png", reason: "no_patch" },
    ]);
  });

  it("excludes a single diff that is too large for one message", () => {
    const huge = `@@ -1 +1,3 @@\n${"+x".repeat(60_000)}\n+y`;
    const scope = selectScope([file("huge.ts", { patch: huge, additions: 3 })]);
    expect(scope.excluded).toEqual([
      { filename: "huge.ts", reason: "too_large" },
    ]);
  });

  it("respects the total byte budget", () => {
    const patch = `@@ -1 +1,2 @@\n${"+".padEnd(40_000, "x")}\n+y`;
    const files = Array.from({ length: 8 }, (_, i) =>
      file(`p${i}.ts`, { patch, additions: 2, deletions: 0 }),
    );
    const scope = selectScope(files);
    expect(scope.reviewed.length).toBeLessThan(8);
    expect(scope.excluded.every((e) => e.reason === "size_budget")).toBe(true);
    const total = scope.reviewed.reduce(
      (sum, f) => sum + Buffer.byteLength(f.annotated),
      0,
    );
    expect(total).toBeLessThanOrEqual(DEFAULT_SCOPE_LIMITS.maxDiffBytes);
  });
});
