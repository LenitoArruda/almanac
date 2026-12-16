import { describe, expect, it } from "vitest";
import { checkRepoPath, isBinaryPath } from "./paths.js";

describe("checkRepoPath", () => {
  it.each([
    "apps/api/src/main.ts",
    "README.md",
    ".docs/QA.md",
    "apps/web/src/env.d.ts",
    "apps/api/src/modules/agents/secrets.ts",
    "apps/api/src/modules/agents/credentials.spec.ts",
  ])("accepts %s", (path) => {
    expect(checkRepoPath(path)).toEqual({ ok: true, path });
  });

  it.each([
    ".github/workflows/pr-qa.yml",
    ".GitHub/workflows/x.yml",
    ".env",
    ".env.local",
    "apps/api/.env.production",
    "package.json",
    "apps/api/Package.JSON",
    "bun.lock",
    "yarn.lock",
    "pnpm-lock.yaml",
    "package-lock.json",
    ".git/config",
    "sub/.git/hooks/pre-commit",
    "lefthook.yml",
    ".npmrc",
    ".agents/skills/x.md",
    ".claude/settings.json",
    "AGENTS.md",
    "apps/api/AGENTS.md",
    "keys/server.pem",
    "deploy/id_rsa",
    "config/credentials.json",
    "config/secrets.yaml",
    "node_modules/pkg/index.js",
  ])("refuses the protected path %s", (path) => {
    const result = checkRepoPath(path);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("forbidden_path");
  });

  it.each([
    "",
    "/etc/passwd",
    "C:/Windows/system.ini",
    "../outside.ts",
    "a/../../b.ts",
    "a//b.ts",
    "./a.ts",
    "a\\b.ts",
    "a\0b.ts",
    "a/\u0007/b.ts",
    "x/".repeat(200) + "f.ts",
  ])("refuses the malformed path %j", (path) => {
    const result = checkRepoPath(path);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("invalid_path");
  });
});

describe("isBinaryPath", () => {
  it("flags binary extensions only", () => {
    expect(isBinaryPath("logo.PNG")).toBe(true);
    expect(isBinaryPath("a/b.woff2")).toBe(true);
    expect(isBinaryPath("a/b.ts")).toBe(false);
    expect(isBinaryPath("Makefile")).toBe(false);
  });
});
