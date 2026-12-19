#!/usr/bin/env bun
import {
  appendFile,
  lstat,
  mkdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { buildChangeset, describeRejection } from "./changeset.js";
import { formatCommitMessage, formatConventionalTitle } from "./commit.js";
import { readLimits, readModel } from "./config.js";
import { BRANCH_PREFIX, DEFAULT_ORIGIN_LABEL } from "./constants.js";
import { decideGate, isAgentBranchOfIssue, type Trigger } from "./gate.js";
import { GitHubClient } from "./github.js";
import { parseImplementation, parseSelection } from "./model-output.js";
import { ModelCallError, callModel } from "./openai-cli.js";
import { detectOrigin } from "./origin.js";
import {
  buildImplementationPrompt,
  buildSelectionPrompt,
  type LoadedFile,
} from "./prompt.js";
import { collectSecretValues, redactSecrets } from "./redact.js";
import {
  renderDeclineComment,
  renderFailureComment,
  renderLimitComment,
  renderPrBody,
  renderPrComment,
} from "./render.js";
import { candidatePaths, listTrackedFiles } from "./tracked.js";
import type {
  FailureCode,
  IssueInfo,
  ProposalArtifact,
  TrackedFile,
} from "./types.js";

type Env = Record<string, string | undefined>;

interface GateFile {
  outcome: "skip" | "limit" | "run";
  reason?: string;
  branch?: string;
  openAgentPrs: number;
}

function flag(args: string[], name: string, fallback: string): string {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? (args[index + 1] as string) : fallback;
}

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}

function issueNumber(env: Env): number {
  const value = Number(required(env, "ISSUE_NUMBER"));
  if (!Number.isInteger(value) || value <= 0)
    throw new Error("ISSUE_NUMBER is not a valid number");
  return value;
}

function client(env: Env, tokenName: string): GitHubClient {
  return new GitHubClient(
    required(env, "GITHUB_REPOSITORY"),
    required(env, tokenName),
    fetch,
    env["GITHUB_API_URL"] ?? "https://api.github.com",
  );
}

async function setOutput(env: Env, name: string, value: string): Promise<void> {
  const file = env["GITHUB_OUTPUT"];
  if (file) await appendFile(file, `${name}=${value}\n`, "utf8");
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

function runUrl(env: Env): string | undefined {
  const server = env["GITHUB_SERVER_URL"];
  const repo = env["GITHUB_REPOSITORY"];
  const run = env["GITHUB_RUN_ID"];
  return server && repo && run
    ? `${server}/${repo}/actions/runs/${run}`
    : undefined;
}

// ---------------------------------------------------------------------------------------------
// gate: eligibility, idempotency and limit, before any model call (CA2, CA7, CA12)
// ---------------------------------------------------------------------------------------------
async function gate(args: string[], env: Env): Promise<void> {
  const out = flag(args, "out", "gate");
  const github = client(env, "GITHUB_TOKEN");
  const number = issueNumber(env);
  const limits = readLimits(env);
  const trigger: Trigger =
    env["GITHUB_EVENT_NAME"] === "workflow_dispatch"
      ? "manual"
      : "issue_opened";

  const issue = await github.getIssue(number);
  // A permission lookup that fails is an error (fail closed), not "no permission".
  const permission = await github.getCollaboratorPermission(issue.authorLogin);
  const [comments, issueBranches, openPullRequests] = await Promise.all([
    github.listComments(number),
    github.listBranches(`${BRANCH_PREFIX}${number}`),
    github.listOpenPullRequests(),
  ]);
  const decision = decideGate({
    trigger,
    repo: required(env, "GITHUB_REPOSITORY"),
    issue,
    permission,
    comments,
    issueBranches: issueBranches.filter((name) =>
      isAgentBranchOfIssue(name, number),
    ),
    openPullRequests,
    limits,
  });
  const openAgentPrs = openPullRequests.filter((pr) =>
    pr.headRef.startsWith(BRANCH_PREFIX),
  ).length;
  const file: GateFile = {
    outcome: decision.outcome,
    openAgentPrs,
    ...(decision.outcome === "skip" ? { reason: decision.reason } : {}),
    ...(decision.outcome === "run" ? { branch: decision.branch } : {}),
  };
  await mkdir(out, { recursive: true });
  await writeFile(join(out, "gate.json"), JSON.stringify(file), "utf8");
  await writeFile(join(out, "issue.json"), JSON.stringify(issue), "utf8");
  await setOutput(env, "outcome", decision.outcome);
  console.log(
    `Issue #${number}: ${decision.outcome}${decision.outcome === "skip" ? ` (${decision.reason})` : ""}`,
  );
}

// ---------------------------------------------------------------------------------------------
// propose: two model calls, then a validated proposal (CA3, CA5, CA6, CA9, CA11)
// ---------------------------------------------------------------------------------------------
async function loadFile(
  root: string,
  path: string,
  maxChars: number,
): Promise<string | null> {
  const full = join(root, path);
  const info = await lstat(full);
  if (!info.isFile()) return null; // never follow a symlink
  const content = await readFile(full, "utf8");
  return content.length > maxChars || content.includes("\0") ? null : content;
}

async function propose(args: string[], env: Env): Promise<void> {
  const input = flag(args, "in", "gate");
  const out = flag(args, "out", "proposal");
  await mkdir(out, { recursive: true });
  const write = (artifact: ProposalArtifact) =>
    writeFile(join(out, "proposal.json"), JSON.stringify(artifact), "utf8");

  try {
    const limits = readLimits(env);
    const model = readModel(env);
    const issue = await readJson<IssueInfo>(join(input, "issue.json"));
    const tracked = await listTrackedFiles(".");
    const candidates = candidatePaths(tracked);
    const candidateSet = new Set(candidates);

    const selectionPrompt = buildSelectionPrompt(issue, candidates, limits);
    const selection = parseSelection(
      await callModel({ model, ...selectionPrompt, env }),
    );
    if (!selection.ok) {
      await write({ outcome: "failed", code: "invalid_model_response" });
      process.exitCode = 1;
      return;
    }
    if (selection.value.decision === "decline") {
      await write({
        outcome: "decline",
        reason: selection.value.reason,
        questions: selection.value.questions,
      });
      return;
    }
    const loaded: LoadedFile[] = [];
    for (const path of selection.value.files) {
      if (!candidateSet.has(path)) continue;
      const content = await loadFile(".", path, limits.maxFileChars);
      if (content !== null) loaded.push({ path, content });
    }
    if (loaded.length === 0) {
      await write({ outcome: "failed", code: "invalid_model_response" });
      process.exitCode = 1;
      return;
    }

    const implementPrompt = buildImplementationPrompt(issue, loaded, limits);
    const proposal = parseImplementation(
      await callModel({
        model,
        system: implementPrompt.system,
        user: implementPrompt.user,
        env,
      }),
    );
    if (!proposal.ok) {
      await write({ outcome: "failed", code: "invalid_model_response" });
      process.exitCode = 1;
      return;
    }
    if (proposal.value.decision === "decline") {
      await write({
        outcome: "decline",
        reason: proposal.value.reason,
        questions: proposal.value.questions,
      });
      return;
    }

    const title = formatConventionalTitle(proposal.value.title);
    if (!title) {
      await write({ outcome: "failed", code: "invalid_model_response" });
      process.exitCode = 1;
      return;
    }
    const contents = new Map(loaded.map((file) => [file.path, file.content]));
    const result = buildChangeset({
      files: proposal.value.files,
      limits,
      tracked,
      readPaths: new Set(implementPrompt.included),
      readBase: (path) => contents.get(path) ?? "",
    });
    if (!result.ok) {
      await write({
        outcome: "decline",
        reason: describeRejection(result.rejection),
        questions: [
          "Could you narrow the request, or split it into smaller issues that only touch application code and tests?",
        ],
      });
      console.log(`Proposal rejected: ${result.rejection.code}`);
      return;
    }
    await write({
      outcome: "implement",
      baseSha: required(env, "GITHUB_SHA"),
      title,
      prSummary: proposal.value.prSummary,
      files: proposal.value.files,
      readPaths: implementPrompt.included,
    });
    console.log(
      `Proposal ready: ${result.changeset.files.length} files, ${result.changeset.totalChangedLines} lines.`,
    );
  } catch (error) {
    const code: FailureCode =
      error instanceof ModelCallError ? error.code : "internal_error";
    await write({ outcome: "failed", code });
    process.exitCode = 1;
    throw error;
  }
}

// ---------------------------------------------------------------------------------------------
// respond: the only job that writes to GitHub (PR or comment), with the App token (CA3, CA8, CA11)
// ---------------------------------------------------------------------------------------------
async function respond(args: string[], env: Env): Promise<void> {
  const input = flag(args, "in", "gate");
  const proposalDir = flag(args, "proposal", "proposal");
  const github = client(env, "AGENT_TOKEN");
  const known = collectSecretValues(env);
  const number = issueNumber(env);
  const issue = await readJson<IssueInfo>(join(input, "issue.json"));
  const gateFile = await readJson<GateFile>(join(input, "gate.json"));
  const origin = detectOrigin(
    issue,
    env["ISSUE_AGENT_ORIGIN_LABEL"] || DEFAULT_ORIGIN_LABEL,
  );
  const comment = (body: string) =>
    github.createComment(number, redactSecrets(body, known));

  if (gateFile.outcome === "limit") {
    await comment(renderLimitComment(gateFile.openAgentPrs, origin));
    console.log("Limit comment posted.");
    return;
  }

  const artifact = await readJson<ProposalArtifact>(
    join(proposalDir, "proposal.json"),
  ).catch(() => null);

  if (
    env["PROPOSE_RESULT"] !== "success" ||
    artifact === null ||
    artifact.outcome === "failed"
  ) {
    const code =
      artifact?.outcome === "failed" ? artifact.code : "propose_failed";
    await comment(renderFailureComment(code, runUrl(env), origin));
    console.log("Failure comment posted.");
    return;
  }

  if (artifact.outcome === "decline") {
    await comment(
      renderDeclineComment({
        reason: artifact.reason,
        questions: artifact.questions,
        origin,
        knownSecrets: known,
      }),
    );
    console.log("Decline comment posted.");
    return;
  }

  // Implement: validate everything again on trusted data before writing anything (CA6, CA9).
  const failWith = async (code: FailureCode): Promise<never> => {
    await comment(renderFailureComment(code, runUrl(env), origin));
    throw new Error(`Aborted: ${code}`);
  };
  const limits = readLimits(env);
  const title = formatConventionalTitle(artifact.title);
  if (!title || artifact.baseSha !== env["GITHUB_SHA"])
    return failWith("internal_error");
  const tracked: TrackedFile[] = await listTrackedFiles(".");
  const contents = new Map<string, string>();
  for (const path of artifact.readPaths) {
    const content = await loadFile(".", path, limits.maxFileChars);
    if (content !== null) contents.set(path, content);
  }
  const result = buildChangeset({
    files: artifact.files,
    limits,
    tracked,
    readPaths: new Set(contents.keys()),
    readBase: (path) => contents.get(path) ?? "",
  });
  if (!result.ok) {
    await comment(
      renderDeclineComment({
        reason: describeRejection(result.rejection),
        questions: [
          "Could you narrow the request, or split it into smaller issues that only touch application code and tests?",
        ],
        origin,
      }),
    );
    console.log(`Proposal rejected on revalidation: ${result.rejection.code}`);
    return;
  }

  const branch = gateFile.branch;
  if (!branch || !branch.startsWith(BRANCH_PREFIX))
    throw new Error("Unexpected branch name");
  let branchCreated = false;
  let pr: { number: number; url: string };
  try {
    const base = await github.getDefaultBranch();
    await github.createBranchWithCommit({
      branch,
      baseSha: artifact.baseSha,
      message: formatCommitMessage(title, number),
      changeset: result.changeset,
    });
    branchCreated = true;
    pr = await github.createPullRequest({
      title,
      head: branch,
      base,
      body: redactSecrets(
        renderPrBody({
          issueNumber: number,
          summary: artifact.prSummary,
          changeset: result.changeset,
          origin,
          knownSecrets: known,
        }),
        known,
      ),
    });
  } catch (error) {
    // No partial branch or PR is left behind (CA11).
    if (branchCreated) await github.deleteBranch(branch).catch(() => undefined);
    await comment(
      renderFailureComment("internal_error", runUrl(env), origin),
    ).catch(() => undefined);
    throw error;
  }
  await comment(renderPrComment(pr.number, origin));
  console.log(`Opened PR #${pr.number} from ${branch}.`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const env: Env = process.env;
  switch (command) {
    case "gate":
      return gate(args, env);
    case "propose":
      return propose(args, env);
    case "respond":
      return respond(args, env);
    default:
      throw new Error(`Unknown command: ${command ?? "(none)"}`);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(redactSecrets(message, collectSecretValues(process.env)));
  process.exit(1);
});
