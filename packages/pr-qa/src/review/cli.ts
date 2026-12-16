#!/usr/bin/env bun
import { randomUUID } from "node:crypto";
import { GitHubClient } from "../github.js";
import { redactSecrets } from "../redact.js";
import {
  prepareReview,
  publishFailure,
  publishFromFiles,
  runReviewModel,
  type Env,
} from "./commands.js";

function flag(args: string[], name: string, fallback: string): string {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? (args[index + 1] as string) : fallback;
}

function required(env: Env, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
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

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  const env: Env = process.env;
  switch (command) {
    case "prepare": {
      const result = await prepareReview({
        client: client(env),
        prNumber: prNumber(env),
        root: flag(args, "root", "."),
        outDir: flag(args, "out", "review-context"),
        nonce: randomUUID(),
        env,
      });
      console.log(`PR #${prNumber(env)}: ${result.reason}`);
      return;
    }
    case "review": {
      await runReviewModel({
        inDir: flag(args, "in", "review-context"),
        outDir: flag(args, "out", "review-output"),
        env,
        timeoutMs: Number(flag(args, "timeout-ms", String(5.5 * 60_000))),
      });
      console.log("Model answer saved.");
      return;
    }
    case "publish": {
      const result = await publishFromFiles({
        client: client(env),
        contextDir: flag(args, "context", "review-context"),
        outputDir: flag(args, "output", "review-output"),
        env,
        now: new Date(),
      });
      console.log(
        result.action === "skipped"
          ? "Review already published; nothing to do."
          : `Verdict: ${result.verdict}; review ${result.reviewId} (${result.event}, ${result.inlineCount} inline comments).`,
      );
      return;
    }
    case "fail-notice": {
      const result = await publishFailure({
        client: client(env),
        prNumber: prNumber(env),
        env,
        now: new Date(),
      });
      console.log(`Failure notice: ${result}.`);
      return;
    }
    default:
      throw new Error(`Unknown command: ${command ?? "(none)"}`);
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(redactSecrets(message));
  process.exit(1);
});
