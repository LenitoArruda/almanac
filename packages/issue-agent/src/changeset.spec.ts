import { describe, expect, it } from "vitest";
import {
  buildChangeset,
  describeRejection,
  type ChangesetInput,
} from "./changeset.js";
import { fakeOpenAiKey, limits } from "./test-helpers.js";
import type { ProposedFile, TrackedFile } from "./types.js";

const base: Record<string, string> = {
  "apps/api/src/a.ts": "line1\nline2\nline3\n",
  "apps/api/src/b.ts": "const b = 1;\n",
  "README.md": "# Title\n",
};

const tracked: TrackedFile[] = [
  ...Object.keys(base).map((path) => ({ path, mode: "100644" })),
  { path: "apps/api/src/link.ts", mode: "120000" },
  { path: "scripts/run.sh", mode: "100755" },
  { path: "package.json", mode: "100644" },
  { path: ".github/workflows/pr-qa.yml", mode: "100644" },
  { path: "unread.ts", mode: "100644" },
];

const readPaths = new Set([
  "apps/api/src/a.ts",
  "apps/api/src/b.ts",
  "README.md",
  "apps/api/src/link.ts",
  "package.json",
  ".github/workflows/pr-qa.yml",
]);

function run(files: ProposedFile[], overrides: Partial<ChangesetInput> = {}) {
  return buildChangeset({
    files,
    limits: limits(),
    tracked,
    readPaths,
    readBase: (path) => base[path] ?? "",
    ...overrides,
  });
}

function rejectionOf(
  files: ProposedFile[],
  overrides: Partial<ChangesetInput> = {},
) {
  const result = run(files, overrides);
  if (result.ok) throw new Error("expected a rejection");
  return result.rejection;
}

describe("buildChangeset", () => {
  it("builds a validated changeset and counts the real diff", () => {
    const result = run([
      {
        path: "apps/api/src/a.ts",
        action: "replace",
        content: "line1\nLINE2\nline3",
      },
      { path: "apps/api/src/new.ts", action: "create", content: "export {};" },
      { path: "apps/api/src/b.ts", action: "delete" },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const [replace, create, remove] = result.changeset.files;
    expect(replace).toMatchObject({
      action: "replace",
      added: 1,
      removed: 1,
      mode: "100644",
    });
    expect(replace?.content).toBe("line1\nLINE2\nline3\n"); // trailing newline kept
    expect(create).toMatchObject({
      action: "create",
      added: 1,
      removed: 0,
      content: "export {};\n",
    });
    expect(remove).toMatchObject({ action: "delete", added: 0, removed: 1 });
    expect(result.changeset.totalChangedLines).toBe(4);
  });

  it("drops a replace that changes nothing and refuses an empty result", () => {
    expect(
      rejectionOf([
        { path: "README.md", action: "replace", content: "# Title\n" },
      ]).code,
    ).toBe("empty_change");
  });

  it("keeps the executable bit", () => {
    const result = run(
      [{ path: "scripts/run.sh", action: "replace", content: "echo 2\n" }],
      { readPaths: new Set(["scripts/run.sh"]), readBase: () => "echo 1\n" },
    );
    expect(result.ok && result.changeset.files[0]?.mode).toBe("100755");
  });

  describe("forbidden files (CA6)", () => {
    it.each([
      ".github/workflows/pr-qa.yml",
      "package.json",
      ".env",
      "bun.lock",
      "../etc/passwd",
    ])("refuses %s", (path) => {
      const code = rejectionOf([
        { path, action: "create", content: "x\n" },
      ]).code;
      expect(["forbidden_path", "invalid_path"]).toContain(code);
    });

    it("refuses to replace or delete a protected tracked file", () => {
      expect(
        rejectionOf([
          { path: "package.json", action: "replace", content: "{}" },
        ]).code,
      ).toBe("forbidden_path");
      expect(
        rejectionOf([{ path: ".github/workflows/pr-qa.yml", action: "delete" }])
          .code,
      ).toBe("forbidden_path");
    });

    it("applies even when the rest of the proposal is fine", () => {
      const rejection = rejectionOf([
        { path: "apps/api/src/a.ts", action: "replace", content: "x\n" },
        {
          path: ".github/workflows/evil.yml",
          action: "create",
          content: "on: push\n",
        },
      ]);
      expect(rejection.code).toBe("forbidden_path");
      expect(describeRejection(rejection)).toContain("not allowed to modify");
    });
  });

  describe("limits (CA6)", () => {
    it("refuses more than the file limit", () => {
      const files: ProposedFile[] = Array.from({ length: 11 }, (_, i) => ({
        path: `src/f${i}.ts`,
        action: "create",
        content: "x\n",
      }));
      expect(rejectionOf(files).code).toBe("too_many_files");
      expect(run(files.slice(0, 10)).ok).toBe(true);
    });

    it("refuses more than the line limit, from the real diff", () => {
      const big = Array.from({ length: 501 }, (_, i) => `l${i}`).join("\n");
      expect(
        rejectionOf([{ path: "src/big.ts", action: "create", content: big }])
          .code,
      ).toBe("too_many_lines");
      const ok = Array.from({ length: 500 }, (_, i) => `l${i}`).join("\n");
      expect(
        run([{ path: "src/ok.ts", action: "create", content: ok }]).ok,
      ).toBe(true);
    });

    it("refuses an oversized or binary file", () => {
      expect(
        rejectionOf(
          [{ path: "src/x.ts", action: "create", content: "x".repeat(200) }],
          { limits: limits({ maxFileChars: 100 }) },
        ).code,
      ).toBe("file_too_large");
      expect(
        rejectionOf([{ path: "src/x.ts", action: "create", content: "a\0b" }])
          .code,
      ).toBe("invalid_content");
    });
  });

  describe("what the model may touch", () => {
    it("refuses to replace a file it was not shown", () => {
      expect(
        rejectionOf([{ path: "unread.ts", action: "replace", content: "x\n" }])
          .code,
      ).toBe("not_in_context");
    });

    it("refuses untracked files, symlinks and overwriting by create", () => {
      expect(
        rejectionOf([{ path: "ghost.ts", action: "replace", content: "x\n" }])
          .code,
      ).toBe("not_tracked");
      expect(
        rejectionOf([
          { path: "apps/api/src/link.ts", action: "replace", content: "x\n" },
        ]).code,
      ).toBe("special_file");
      expect(
        rejectionOf([{ path: "README.md", action: "create", content: "x\n" }])
          .code,
      ).toBe("already_exists");
      expect(
        rejectionOf([{ path: "readme.md", action: "create", content: "x\n" }])
          .code,
      ).toBe("already_exists");
    });

    it("refuses the same path twice, ignoring case", () => {
      expect(
        rejectionOf([
          { path: "src/a.ts", action: "create", content: "x\n" },
          { path: "SRC/A.ts", action: "create", content: "y\n" },
        ]).code,
      ).toBe("duplicate_path");
    });
  });

  describe("secrets (CA10)", () => {
    it("refuses a credential-shaped string in new code", () => {
      const content = `export const key = "${fakeOpenAiKey()}";\n`;
      expect(
        rejectionOf([{ path: "src/k.ts", action: "create", content }]).code,
      ).toBe("secret_in_content");
      expect(
        rejectionOf([
          {
            path: "README.md",
            action: "replace",
            content: `# Title\n${content}`,
          },
        ]).code,
      ).toBe("secret_in_content");
    });

    it("allows a shape that was already in the file", () => {
      const old = `key: ${fakeOpenAiKey()}\n`;
      const result = run(
        [{ path: "README.md", action: "replace", content: `${old}more\n` }],
        { readBase: () => old },
      );
      expect(result.ok).toBe(true);
    });
  });
});
