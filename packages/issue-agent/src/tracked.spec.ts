import { describe, expect, it } from "vitest";
import { candidatePaths, parseLsFiles } from "./tracked.js";

describe("parseLsFiles", () => {
  it("parses `git ls-files -s -z` output, including odd names", () => {
    const sha = "a".repeat(40);
    const out = [
      `100644 ${sha} 0\tsrc/a.ts`,
      `100755 ${sha} 0\tscripts/run.sh`,
      `120000 ${sha} 0\tlink`,
      `100644 ${sha} 0\tdir with space/é.md`,
      "",
    ].join("\0");
    expect(parseLsFiles(out)).toEqual([
      { mode: "100644", path: "src/a.ts" },
      { mode: "100755", path: "scripts/run.sh" },
      { mode: "120000", path: "link" },
      { mode: "100644", path: "dir with space/é.md" },
    ]);
  });
});

describe("candidatePaths", () => {
  it("offers only regular, non-protected, non-binary files, sorted", () => {
    expect(
      candidatePaths([
        { mode: "100644", path: "b.ts" },
        { mode: "100644", path: "a.ts" },
        { mode: "120000", path: "link.ts" },
        { mode: "160000", path: "submodule" },
        { mode: "100644", path: ".github/workflows/x.yml" },
        { mode: "100644", path: "package.json" },
        { mode: "100644", path: "logo.png" },
        { mode: "100644", path: ".env.example" },
      ]),
    ).toEqual(["a.ts", "b.ts"]);
  });
});
