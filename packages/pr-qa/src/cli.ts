#!/usr/bin/env bun
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseAgentReport } from "./agent-output.js";
import { deriveCommandDimensions } from "./check-dimensions.js";
import {
  renderFailureNotice,
  renderForkNotice,
  renderQaComment,
} from "./comment.js";
import {
  parseLinkedIssueNumbers,
  runDiffChecks,
  type DeterministicFindings,
} from "./diff-checks.js";
import { evaluateEligibility } from "./eligibility.js";
import { GitHubClient } from "./github.js";
import { buildPrompt } from "./prompt.js";
import { collectSecretValues, redactSecrets, truncateHead } from "./redact.js";
import { runChecks } from "./run-checks.js";
import type { CheckResult, IssueInfo } from "./types.js";
import { upsertQaComment } from "./upsert.js";
import { buildDimensions, buildFloors, computeVerdict } from "./verdict.js";

type Env = Record<string, string | undefined>;

interface Meta {
  prNumber: number;
  headSha: string;
  findings: DeterministicFindings;
}

const MAX_DIFF_CHARS = 400_000;
const MAX_FILE_PATCH_CHARS = 20_000;

function flag(args: string[], name: string, fallback: string): string {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? (args[index + 1] as string) : fallback;
}

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

function runUrl(env: Env): string | undefined {
  const server = env["GITHUB_SERVER_URL"];
  const repo = env["GITHUB_REPOSITORY"];
  const run = env["GITHUB_RUN_ID"];
  return server && repo && run
    ? `${server}/${repo}/actions/runs/${run}`
    : undefined;
}

function client(env: Env): GitHubClient {
  return new GitHubClient(
    required(env, "GITHUB_REPOSITORY"),
    required(env, "GITHUB_TOKEN"),
    fetch,
    env["GITHUB_API_URL"] ?? "https://api.github.com",
  );
}

function prNumber(env: Env): number {
  const value = Number(required(env, "PR_NUMBER"));
  if (!Number.isInteger(value) || value <= 0)
    throw new Error("PR_NUMBER is not a valid number");
  return value;
}

async function setOutput(env: Env, name: string, value: string): Promise<void> {
  const file = env["GITHUB_OUTPUT"];
  if (file) await appendFile(file, `${name}=${value}\n`, "utf8");
}

async function readChecks(dir: string): Promise<CheckResult[]> {
  try {
    return JSON.parse(
      await readFile(join(dir, "checks.json"), "utf8"),
    ) as CheckResult[];
  } catch {
    return [];
  }
}

async function eligibility(env: Env): Promise<void> {
  const github = client(env);
  const number = prNumber(env);
  const pr = await github.getPullRequest(number);
  const result = evaluateEligibility(pr);
  if (result.notify) {
    await upsertQaComment(
      github,
      number,
      renderForkNotice(pr.headSha, new Date()),
    );
  }
  await setOutput(env, "eligible", String(result.eligible));
  await setOutput(env, "head_sha", pr.headSha);
  await setOutput(env, "pr_number", String(number));
  console.log(`PR #${number}: ${result.reason}`);
}

async function runChecksCommand(args: string[], env: Env): Promise<void> {
  const results = await runChecks({
    cwd: flag(args, "cwd", "pr"),
    outDir: flag(args, "out", "results"),
    budgetMs: Number(flag(args, "budget-ms", String(12 * 60_000))),
    commandMs: Number(flag(args, "command-ms", String(6 * 60_000))),
    env: { ...env, CI: "true" },
  });
  for (const result of results) console.log(`${result.id}: ${result.status}`);
}

async function prepare(args: string[], env: Env): Promise<void> {
  const github = client(env);
  const number = prNumber(env);
  const out = flag(args, "out", "agent");
  const resultsDir = flag(args, "results", "results");
  await mkdir(out, { recursive: true });

  const [pr, files, commits, checks] = await Promise.all([
    github.getPullRequest(number),
    github.listFiles(number),
    github.listCommits(number),
    readChecks(resultsDir),
  ]);
  const issues: IssueInfo[] = [];
  for (const issueNumber of parseLinkedIssueNumbers(pr.body).slice(0, 5)) {
    const issue = await github.getIssue(issueNumber);
    if (issue) issues.push(issue);
  }

  const findings = runDiffChecks({
    pr,
    files,
    commits,
    issues,
    extraTexts: checks.map((check) => ({
      source: `the output of ${check.command}`,
      text: check.outputTail,
    })),
  });

  let diff = "";
  for (const file of files) {
    const patch = truncateHead(
      file.patch ?? "[no patch available]",
      MAX_FILE_PATCH_CHARS,
    );
    diff += `\n=== ${file.filename} (${file.status}, +${file.additions} -${file.deletions}) ===\n${patch}\n`;
    if (diff.length > MAX_DIFF_CHARS) {
      diff = `${diff.slice(0, MAX_DIFF_CHARS)}\n[diff truncated]\n`;
      break;
    }
  }

  const known = collectSecretValues(env);
  const write = (name: string, content: string) =>
    writeFile(join(out, name), redactSecrets(content, known), "utf8");
  await write(
    "pr.json",
    JSON.stringify(
      {
        untrusted_data: true,
        title: pr.title,
        description: pr.body,
        author: pr.author,
        base: pr.baseRef,
        commits: commits.map((commit) => ({
          sha: commit.sha.slice(0, 7),
          message: commit.message,
        })),
        linked_issues: issues,
      },
      null,
      2,
    ),
  );
  await write(
    "changed-files.txt",
    files.map((file) => `${file.status}\t${file.filename}`).join("\n"),
  );
  await write("diff.patch", diff);
  await write(
    "checks.md",
    checks
      .map(
        (check) =>
          `## ${check.command}: ${check.status}\n\n${check.outputTail}\n`,
      )
      .join("\n"),
  );
  await writeFile(
    join(out, "deterministic-findings.json"),
    JSON.stringify(findings, null, 2),
    "utf8",
  );
  const meta: Meta = { prNumber: number, headSha: pr.headSha, findings };
  await writeFile(join(out, "meta.json"), JSON.stringify(meta), "utf8");
  await writeFile(
    join(out, "prompt.md"),
    buildPrompt({
      contextDir: join(env["GITHUB_WORKSPACE"] ?? ".", out),
      prDir: join(env["GITHUB_WORKSPACE"] ?? ".", "pr"),
    }),
    "utf8",
  );
  console.log(`Context prepared for PR #${number} (${files.length} files).`);
}

async function publish(args: string[], env: Env): Promise<void> {
  const github = client(env);
  const agentDir = flag(args, "agent", "agent");
  const checks = await readChecks(flag(args, "results", "results"));
  const meta = JSON.parse(
    await readFile(join(agentDir, "meta.json"), "utf8"),
  ) as Meta;
  const report = parseAgentReport(
    await readFile(join(agentDir, "claude-output.json"), "utf8"),
  );

  const floors = buildFloors(deriveCommandDimensions(checks), meta.findings);
  const dimensions = buildDimensions(floors, report.dimensions);
  const verdict = computeVerdict(dimensions);
  const known = collectSecretValues(env);
  const body = redactSecrets(
    renderQaComment({
      verdict,
      dimensions,
      checks,
      overview: report.overview,
      notVerified: report.notVerified,
      commitSha: meta.headSha,
      now: new Date(),
      runUrl: runUrl(env),
    }),
    known,
  );
  const result = await upsertQaComment(github, meta.prNumber, body);
  console.log(
    `Verdict: ${verdict}; comment ${result.action} (#${result.commentId}).`,
  );
}

async function failNotice(args: string[], env: Env): Promise<void> {
  const github = client(env);
  const number = prNumber(env);
  const checks = await readChecks(flag(args, "results", "results"));
  const pr = await github.getPullRequest(number);
  const body = redactSecrets(
    renderFailureNotice({
      reason:
        env["FAILURE_REASON"] ??
        "A job of the QA workflow failed, timed out or was cancelled.",
      commitSha: pr.headSha,
      now: new Date(),
      runUrl: runUrl(env),
      checks,
    }),
    collectSecretValues(env),
  );
  await upsertQaComment(github, number, body);
  console.log("Failure notice published.");
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const env: Env = process.env;
  switch (command) {
    case "eligibility":
      return eligibility(env);
    case "run-checks":
      return runChecksCommand(args, env);
    case "prepare":
      return prepare(args, env);
    case "publish":
      return publish(args, env);
    case "fail-notice":
      return failNotice(args, env);
    default:
      throw new Error(`Unknown command: ${command ?? "(none)"}`);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(redactSecrets(message));
  process.exit(1);
});
