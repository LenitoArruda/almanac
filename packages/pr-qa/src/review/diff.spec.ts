import { describe, expect, it } from "vitest";
import { annotatePatch, parsePatchLines } from "./diff.js";
import { SAMPLE_LINES, SAMPLE_PATCH } from "./test-helpers.js";

describe("parsePatchLines", () => {
  it("returns the new-file lines of every hunk, with their kind", () => {
    const lines = parsePatchLines(SAMPLE_PATCH);
    expect([...lines.keys()]).toEqual(SAMPLE_LINES);
    expect(lines.get(1)).toBe("context");
    expect(lines.get(2)).toBe("added");
    expect(lines.get(22)).toBe("added");
  });

  it("does not count deleted lines nor the no-newline marker", () => {
    const lines = parsePatchLines(
      [
        "@@ -1,2 +1,2 @@",
        "-old",
        "\\ No newline at end of file",
        "+new",
        " keep",
      ].join("\n"),
    );
    expect([...lines.keys()]).toEqual([1, 2]);
  });

  it("ignores text before the first hunk (file headers)", () => {
    const lines = parsePatchLines(
      ["--- a/x", "+++ b/x", "@@ -5 +5 @@", "+only"].join("\n"),
    );
    expect([...lines.keys()]).toEqual([5]);
  });

  it("returns nothing for a patch without hunks", () => {
    expect(parsePatchLines("").size).toBe(0);
  });
});

describe("annotatePatch", () => {
  it("prefixes each new-file line with its number and leaves deleted lines unnumbered", () => {
    const out = annotatePatch(SAMPLE_PATCH).split("\n");
    expect(out[0]).toBe("@@ -1,4 +1,5 @@");
    expect(out[1]).toBe('    1 |  import a from "a";');
    expect(out[2]).toBe("      | -const x = 1;");
    expect(out[3]).toBe("    2 | +const x = 2;");
    expect(out[6]).toBe("@@ -20,2 +21,3 @@");
    expect(out[8]).toBe("   22 | +added");
  });
});
