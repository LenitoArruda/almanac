import { spawn } from "node:child_process";
import type { FailureCode } from "./types.js";

export interface ProcessResult {
  exitCode: number | null;
  stdout: string;
  timedOut: boolean;
}

export interface ProcessOptions {
  env: Record<string, string>;
  timeoutMs: number;
  maxOutputBytes: number;
}

/** Injectable process runner: tests replace it, nothing here needs a real `openai` binary. */
export type RunProcess = (
  command: string,
  args: string[],
  options: ProcessOptions,
) => Promise<ProcessResult>;

/** A failure of the model call. The message is fixed text: CLI output never travels with it. */
export class ModelCallError extends Error {
  constructor(
    readonly code: FailureCode,
    message: string,
  ) {
    super(message);
    this.name = "ModelCallError";
  }
}

/**
 * `openai api chat.completions.create` of the OpenAI CLI pinned in the workflow (2.30.0).
 * `-g ROLE CONTENT` pairs are the only way to pass messages; `-M` (max_tokens) and `-t`
 * (temperature) are not passed because some newer models reject them.
 */
export function buildCliArgs(
  model: string,
  system: string,
  user: string,
): string[] {
  return [
    "api",
    "chat.completions.create",
    "-m",
    model,
    "-g",
    "system",
    system,
    "-g",
    "user",
    user,
  ];
}

/** The CLI only gets what it needs: the key, PATH and locale. No GitHub token reaches it. */
export function cliEnvironment(
  env: Record<string, string | undefined>,
): Record<string, string> {
  const out: Record<string, string> = { PYTHONIOENCODING: "utf-8" };
  for (const name of [
    "OPENAI_API_KEY",
    "PATH",
    "HOME",
    "LANG",
    "LC_ALL",
    "SYSTEMROOT",
    "TMPDIR",
  ]) {
    const value = env[name];
    if (value) out[name] = value;
  }
  return out;
}

export const defaultRunProcess: RunProcess = (command, args, options) =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env: options.env,
      stdio: ["ignore", "pipe", "ignore"],
      shell: false,
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, options.timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size <= options.maxOutputBytes) chunks.push(chunk);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (exitCode) => {
      clearTimeout(timer);
      resolve({
        exitCode,
        stdout: Buffer.concat(chunks).toString("utf8"),
        timedOut,
      });
    });
  });

export interface CallModelOptions {
  model: string;
  system: string;
  user: string;
  env: Record<string, string | undefined>;
  timeoutMs?: number;
  run?: RunProcess;
}

const MAX_OUTPUT_BYTES = 1_000_000;

/** Runs one chat completion through the CLI and returns the text it printed. */
export async function callModel(options: CallModelOptions): Promise<string> {
  const run = options.run ?? defaultRunProcess;
  let result: ProcessResult;
  try {
    result = await run(
      "openai",
      buildCliArgs(options.model, options.system, options.user),
      {
        env: cliEnvironment(options.env),
        timeoutMs: options.timeoutMs ?? 120_000,
        maxOutputBytes: MAX_OUTPUT_BYTES,
      },
    );
  } catch {
    throw new ModelCallError(
      "model_call_failed",
      "the OpenAI CLI could not be started",
    );
  }
  if (result.timedOut)
    throw new ModelCallError("timeout", "the model call timed out");
  if (result.exitCode !== 0)
    throw new ModelCallError(
      "model_call_failed",
      "the OpenAI CLI exited with an error",
    );
  if (result.stdout.trim() === "")
    throw new ModelCallError(
      "model_call_failed",
      "the OpenAI CLI returned no text",
    );
  return result.stdout;
}
