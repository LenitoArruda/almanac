import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { collectSecretValues, redactSecrets } from "../redact.js";
import { evaluateReviewEligibility } from "./eligibility.js";
import { findManipulation } from "./manipulation.js";
import { parseReviewOutput } from "./model-output.js";
import {
  buildReviewMessages,
  type Conventions,
  type ReviewMessages,
} from "./prompt.js";
import {
  publishFailureNotice,
  publishReview,
  type PublishResult,
  type ReviewClient,
} from "./publish.js";
import { runOpenAiReview, type RunOpenAiInput } from "./runner.js";
import { selectScope, type ReviewScope } from "./scope.js";
import type { ReviewFinding } from "./types.js";

export type Env = Record<string, string | undefined>;

export const DEFAULT_MODEL = "gpt-4.1";

/** What `prepare` hands to `publish` (trusted code wrote it, in a job without the OpenAI key). */
interface Meta {
  prNumber: number;
  headSha: string;
  scope: ReviewScope;
  codeFindings: ReviewFinding[];
}

export interface PrepareResult {
  eligible: boolean;
  reason: string;
  headSha: string;
}

async function setOutput(env: Env, name: string, value: string): Promise<void> {
  const file = env["GITHUB_OUTPUT"];
  if (file) await appendFile(file, `${name}=${value}\n`, "utf8");
}

export function runUrl(env: Env): string | undefined {
  const server = env["GITHUB_SERVER_URL"];
  const repo = env["GITHUB_REPOSITORY"];
  const run = env["GITHUB_RUN_ID"];
  return server && repo && run
    ? `${server}/${repo}/actions/runs/${run}`
    : undefined;
}

export async function readConventions(root: string): Promise<Conventions> {
  const read = (name: string) => readFile(join(root, ".docs", name), "utf8");
  const [rules, development, qa] = await Promise.all([
    read("RULES.md"),
    read("DEVELOPMENT.md"),
    read("QA.md"),
  ]);
  return { rules, development, qa };
}

/**
 * Job `prepare`: eligibility (CA1, CA2, CA9), the diff within the limits and the prompt. Only
 * reads from GitHub; nothing of the PR is checked out or executed.
 */
export async function prepareReview(input: {
  client: ReviewClient;
  prNumber: number;
  root: string;
  outDir: string;
  nonce: string;
  env: Env;
}): Promise<PrepareResult> {
  const { client, prNumber } = input;
  const pr = await client.getPullRequest(prNumber);
  const reviews = await client.listReviews(prNumber);
  const verdict = evaluateReviewEligibility(pr, reviews);
  const finish = async (eligible: boolean, reason: string) => {
    await setOutput(input.env, "eligible", String(eligible));
    await setOutput(input.env, "head_sha", pr.headSha);
    return { eligible, reason, headSha: pr.headSha };
  };
  if (!verdict.eligible) return finish(false, verdict.reason);

  const [files, commits, conventions] = await Promise.all([
    client.listFiles(prNumber),
    client.listCommits(prNumber),
    readConventions(input.root),
  ]);
  const scope = selectScope(files);
  // Nothing the model can read (only lock files or binaries): no review and no comment.
  if (scope.reviewed.length === 0) return finish(false, "nothing_to_review");

  const messages = buildReviewMessages({
    conventions,
    pr,
    commits,
    scope,
    nonce: input.nonce,
  });
  const meta: Meta = {
    prNumber,
    headSha: pr.headSha,
    scope: {
      ...scope,
      reviewed: scope.reviewed.map((file) => ({ ...file, annotated: "" })),
    },
    codeFindings: findManipulation({ pr, commits, files }),
  };
  await mkdir(input.outDir, { recursive: true });
  await writeFile(
    join(input.outDir, "prompt.json"),
    JSON.stringify(messages),
    "utf8",
  );
  await writeFile(
    join(input.outDir, "meta.json"),
    JSON.stringify(meta),
    "utf8",
  );
  return finish(true, "eligible");
}

/** Job `review`: the only place with the OpenAI key; it runs the CLI and keeps the raw answer. */
export async function runReviewModel(input: {
  inDir: string;
  outDir: string;
  env: Env;
  timeoutMs: number;
  command?: readonly string[];
  globalArgs?: readonly string[];
}): Promise<void> {
  const messages = JSON.parse(
    await readFile(join(input.inDir, "prompt.json"), "utf8"),
  ) as ReviewMessages;
  const options: RunOpenAiInput = {
    command: input.command ?? ["openai"],
    globalArgs: input.globalArgs,
    model: input.env["PR_REVIEW_MODEL"] || DEFAULT_MODEL,
    messages,
    env: input.env,
    timeoutMs: input.timeoutMs,
  };
  const answer = await runOpenAiReview(options);
  await mkdir(input.outDir, { recursive: true });
  await writeFile(join(input.outDir, "model-output.txt"), answer, "utf8");
}

/**
 * Job `publish`: validates the answer (invalid means a failed review, never a verdict), computes
 * the verdict in code and creates the review.
 */
export async function publishFromFiles(input: {
  client: ReviewClient;
  contextDir: string;
  outputDir: string;
  env: Env;
  now: Date;
}): Promise<PublishResult> {
  const meta = JSON.parse(
    await readFile(join(input.contextDir, "meta.json"), "utf8"),
  ) as Meta;
  const output = parseReviewOutput(
    await readFile(join(input.outputDir, "model-output.txt"), "utf8"),
  );
  const known = collectSecretValues(input.env);
  return publishReview(input.client, {
    prNumber: meta.prNumber,
    commitSha: meta.headSha,
    summary: output.summary,
    findings: [...meta.codeFindings, ...output.findings],
    scope: meta.scope,
    now: input.now,
    runUrl: runUrl(input.env),
    formalState: input.env["PR_REVIEW_FORMAL_STATE"] === "true",
    redact: (text) => redactSecrets(text, known),
  });
}

/** Job `failure-notice` (CA11). */
export async function publishFailure(input: {
  client: ReviewClient;
  prNumber: number;
  env: Env;
  now: Date;
}): Promise<"created" | "updated" | "skipped"> {
  const pr = await input.client.getPullRequest(input.prNumber);
  const known = collectSecretValues(input.env);
  return publishFailureNotice(input.client, input.prNumber, {
    reason:
      input.env["FAILURE_REASON"] ??
      "A job of the review workflow failed, timed out or was cancelled.",
    commitSha: pr.headSha,
    now: input.now,
    runUrl: runUrl(input.env),
    redact: (text) => redactSecrets(text, known),
  });
}
