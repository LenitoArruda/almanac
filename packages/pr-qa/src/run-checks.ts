import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { redactSecrets, truncateTail } from "./redact.js";
import type { CheckId, CheckResult } from "./types.js";

export interface RunOutcome {
  exitCode: number | null;
  timedOut: boolean;
  output: string;
}

export type Runner = (
  command: string[],
  options: {
    cwd: string;
    timeoutMs: number;
    env: Record<string, string | undefined>;
  },
) => Promise<RunOutcome>;

export interface RunChecksOptions {
  cwd: string;
  outDir: string;
  /** Total time budget of all commands. */
  budgetMs: number;
  /** Ceiling of a single command. */
  commandMs: number;
  env: Record<string, string | undefined>;
  runner?: Runner;
  now?: () => number;
}

/** Variables that would let the code under test write to later workflow steps. */
const WORKFLOW_FILE_VARIABLES = [
  "GITHUB_ENV",
  "GITHUB_PATH",
  "GITHUB_OUTPUT",
  "GITHUB_STATE",
  "GITHUB_STEP_SUMMARY",
];

/** Environment for the code of the PR: no workflow command files and no Actions tokens. */
export function sanitizeEnvForUntrustedCode(
  env: Record<string, string | undefined>,
): Record<string, string | undefined> {
  const clean: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(env)) {
    if (WORKFLOW_FILE_VARIABLES.includes(name)) continue;
    if (name.startsWith("ACTIONS_") || name === "GITHUB_TOKEN") continue;
    clean[name] = value;
  }
  return clean;
}

const OUTPUT_KEEP_CHARS = 6000;
const MAX_CAPTURE_CHARS = 400_000;

interface Plan {
  id: CheckId;
  command: string[];
}

/** The commands of QA.md section 1, in execution order (install first). */
export const CHECK_PLAN: Plan[] = [
  {
    id: "install",
    command: ["bun", "install", "--frozen-lockfile", "--ignore-scripts"],
  },
  { id: "lint", command: ["bun", "run", "lint"] },
  { id: "types", command: ["bun", "run", "types:check"] },
  { id: "unit", command: ["bun", "run", "test"] },
  { id: "build", command: ["bun", "run", "build"] },
  { id: "e2e", command: ["bun", "run", "test:e2e"] },
  { id: "evals", command: ["bun", "run", "evals"] },
  { id: "integration", command: ["bun", "run", "test:integration"] },
];

/** Runs a command without a shell, with a hard timeout that kills the whole process group. */
export const spawnRunner: Runner = (command, { cwd, timeoutMs, env }) =>
  new Promise((resolve) => {
    const [program, ...args] = command as [string, ...string[]];
    const detached = process.platform !== "win32";
    const child = spawn(program, args, {
      cwd,
      env: env as NodeJS.ProcessEnv,
      stdio: ["ignore", "pipe", "pipe"],
      detached,
    });
    let output = "";
    let timedOut = false;
    const collect = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      if (output.length > MAX_CAPTURE_CHARS)
        output = output.slice(output.length - MAX_CAPTURE_CHARS);
    };
    child.stdout?.on("data", collect);
    child.stderr?.on("data", collect);
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (detached && child.pid) process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }, timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({
        exitCode: null,
        timedOut,
        output: `${output}\n${error.message}`,
      });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code, timedOut, output });
    });
  });

async function hasIntegrationScript(cwd: string): Promise<boolean> {
  try {
    const manifest = JSON.parse(
      await readFile(join(cwd, "package.json"), "utf8"),
    ) as {
      scripts?: Record<string, string>;
    };
    return typeof manifest.scripts?.["test:integration"] === "string";
  } catch {
    return false;
  }
}

/**
 * Runs the project checks and records one result per command (spec 023 CA2). A command that did
 * not run is recorded as such with the reason, never as passed. The function never throws for a
 * failing command: failures are the data.
 */
export async function runChecks(
  options: RunChecksOptions,
): Promise<CheckResult[]> {
  const runner = options.runner ?? spawnRunner;
  const now = options.now ?? Date.now;
  const started = now();
  const results: CheckResult[] = [];
  let installFailed = false;
  await mkdir(options.outDir, { recursive: true });

  for (const plan of CHECK_PLAN) {
    const command = plan.command.join(" ");
    const skip = async (reason: string) => {
      results.push({
        id: plan.id,
        command,
        status: "not_run",
        exitCode: null,
        durationMs: 0,
        reason,
        outputTail: "",
      });
    };
    if (installFailed) {
      await skip("dependency install failed");
      continue;
    }
    if (
      plan.id === "integration" &&
      !(await hasIntegrationScript(options.cwd))
    ) {
      await skip(
        "no integration test suite exists (no `test:integration` script)",
      );
      continue;
    }
    const remaining = options.budgetMs - (now() - started);
    if (remaining <= 5000) {
      await skip("time budget exhausted");
      continue;
    }
    const begin = now();
    const outcome = await runner(plan.command, {
      cwd: options.cwd,
      timeoutMs: Math.min(options.commandMs, remaining),
      env: sanitizeEnvForUntrustedCode(options.env),
    });
    const tail = truncateTail(redactSecrets(outcome.output), OUTPUT_KEEP_CHARS);
    const status = outcome.timedOut
      ? "timed_out"
      : outcome.exitCode === 0
        ? "passed"
        : "failed";
    if (plan.id === "install" && status !== "passed") installFailed = true;
    results.push({
      id: plan.id,
      command,
      status,
      exitCode: outcome.exitCode,
      durationMs: now() - begin,
      outputTail: tail,
    });
    await writeFile(join(options.outDir, `${plan.id}.log`), tail, "utf8");
  }

  await writeFile(
    join(options.outDir, "checks.json"),
    JSON.stringify(results, null, 2),
    "utf8",
  );
  return results;
}
