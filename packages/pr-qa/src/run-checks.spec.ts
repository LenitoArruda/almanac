import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  runChecks,
  sanitizeEnvForUntrustedCode,
  type Runner,
} from "./run-checks.js";
import { fakeGithubToken } from "./test-helpers.js";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "pr-qa-"));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const options = () => ({
  cwd: dir,
  outDir: join(dir, "out"),
  budgetMs: 600_000,
  commandMs: 60_000,
  env: {},
});

describe("runChecks", () => {
  it("records every command and marks integration as not run without a script (CA2, CA5)", async () => {
    await writeFile(join(dir, "package.json"), JSON.stringify({ scripts: {} }));
    const ran: string[] = [];
    const runner: Runner = async (command) => {
      ran.push(command.join(" "));
      return { exitCode: 0, timedOut: false, output: "ok" };
    };
    const results = await runChecks({ ...options(), runner });
    expect(results.map((r) => `${r.id}:${r.status}`)).toEqual([
      "install:passed",
      "lint:passed",
      "types:passed",
      "unit:passed",
      "build:passed",
      "e2e:passed",
      "evals:passed",
      "integration:not_run",
    ]);
    expect(ran).not.toContain("bun run test:integration");
    expect(
      JSON.parse(await readFile(join(dir, "out", "checks.json"), "utf8")),
    ).toHaveLength(8);
  });

  it("runs the integration suite when the script exists", async () => {
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({ scripts: { "test:integration": "x" } }),
    );
    const runner: Runner = async () => ({
      exitCode: 0,
      timedOut: false,
      output: "",
    });
    const results = await runChecks({ ...options(), runner });
    expect(results.at(-1)).toMatchObject({
      id: "integration",
      status: "passed",
    });
  });

  it("records failures with exit code and keeps going; redacts the output", async () => {
    await writeFile(join(dir, "package.json"), "{}");
    const runner: Runner = async (command) =>
      command.join(" ") === "bun run test"
        ? {
            exitCode: 1,
            timedOut: false,
            output: `FAIL x ${fakeGithubToken()}`,
          }
        : { exitCode: 0, timedOut: false, output: "" };
    const results = await runChecks({ ...options(), runner });
    const unit = results.find((r) => r.id === "unit");
    expect(unit).toMatchObject({ status: "failed", exitCode: 1 });
    expect(unit?.outputTail).toContain("FAIL x");
    expect(unit?.outputTail).not.toContain(fakeGithubToken());
    expect(results.find((r) => r.id === "build")?.status).toBe("passed");
  });

  it("does not run anything else when the install fails", async () => {
    await writeFile(join(dir, "package.json"), "{}");
    const runner: Runner = async () => ({
      exitCode: 1,
      timedOut: false,
      output: "",
    });
    const results = await runChecks({ ...options(), runner });
    expect(results[0]?.status).toBe("failed");
    expect(results.slice(1).every((r) => r.status === "not_run")).toBe(true);
  });

  it("marks timeouts and skips commands when the time budget is spent", async () => {
    await writeFile(join(dir, "package.json"), "{}");
    let clock = 0;
    const runner: Runner = async (command) => {
      clock += 300_000;
      const timedOut = command[2] === "lint";
      return { exitCode: timedOut ? null : 0, timedOut, output: "" };
    };
    const results = await runChecks({
      ...options(),
      budgetMs: 600_000,
      runner,
      now: () => clock,
    });
    expect(results.find((r) => r.id === "lint")?.status).toBe("timed_out");
    expect(results.find((r) => r.id === "types")?.status).toBe("not_run");
    expect(results.find((r) => r.id === "types")?.reason).toMatch(/budget/);
  });
});

describe("sanitizeEnvForUntrustedCode", () => {
  it("drops workflow command files and Actions tokens but keeps the rest", () => {
    const clean = sanitizeEnvForUntrustedCode({
      GITHUB_ENV: "/tmp/env",
      GITHUB_OUTPUT: "/tmp/out",
      ACTIONS_RUNTIME_TOKEN: "x",
      GITHUB_TOKEN: "y",
      PATH: "/bin",
      CI: "true",
    });
    expect(clean).toEqual({ PATH: "/bin", CI: "true" });
  });

  it("passes the sanitized env to the commands", async () => {
    await writeFile(join(dir, "package.json"), "{}");
    let seen: Record<string, string | undefined> = {};
    const runner: Runner = async (_command, { env }) => {
      seen = env;
      return { exitCode: 0, timedOut: false, output: "" };
    };
    await runChecks({
      ...options(),
      env: { GITHUB_ENV: "/tmp/env", FOO: "bar" },
      runner,
    });
    expect(seen).toEqual({ FOO: "bar" });
  });
});
