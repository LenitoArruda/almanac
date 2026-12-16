import { spawn } from "node:child_process";
import type { ReviewMessages } from "./prompt.js";

export class ReviewRunError extends Error {}

export interface RunOpenAiInput {
  /** Executable and its fixed leading arguments, for example `["openai"]`. Never a shell string. */
  command: readonly string[];
  /** Global CLI options that go before `api` (tests use `-b` to reach a local server). */
  globalArgs?: readonly string[];
  model: string;
  messages: ReviewMessages;
  env: Readonly<Record<string, string | undefined>>;
  timeoutMs: number;
  maxOutputBytes?: number;
}

/** Linux refuses one argv string above 131072 bytes (MAX_ARG_STRLEN). */
const MAX_ARG_BYTES = 131_072;
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/;
const PASSTHROUGH_ENV = [
  "PATH",
  "HOME",
  "USERPROFILE",
  "SYSTEMROOT",
  "TEMP",
  "TMP",
  "TMPDIR",
  "LANG",
  "LC_ALL",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "REQUESTS_CA_BUNDLE",
  "HTTPS_PROXY",
  "HTTP_PROXY",
  "NO_PROXY",
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
];

/** The child gets a short allowlist of the environment: the key, never the GitHub token. */
function childEnv(
  env: Readonly<Record<string, string | undefined>>,
): Record<string, string> {
  const out: Record<string, string> = {
    PYTHONIOENCODING: "utf-8",
    PYTHONUTF8: "1",
  };
  for (const name of PASSTHROUGH_ENV) {
    const value = env[name];
    if (value !== undefined) out[name] = value;
  }
  return out;
}

export function buildCliArgs(
  input: Pick<RunOpenAiInput, "model" | "messages" | "globalArgs" | "command">,
): string[] {
  if (!MODEL_NAME.test(input.model))
    throw new ReviewRunError("The model name is not valid.");
  const messages = [input.messages.system, ...input.messages.user];
  for (const message of messages) {
    if (Buffer.byteLength(message, "utf8") >= MAX_ARG_BYTES)
      throw new ReviewRunError("A message is too large for one argument.");
  }
  // No `-M` and no `-t`: the CLI would send `max_tokens`/`temperature`, which newer models refuse.
  return [
    ...input.command.slice(1),
    ...(input.globalArgs ?? []),
    "api",
    "chat.completions.create",
    "-m",
    input.model,
    "-g",
    "system",
    input.messages.system,
    ...input.messages.user.flatMap((content) => ["-g", "user", content]),
  ];
}

/**
 * Runs `openai api chat.completions.create` with the review messages and returns its stdout (the
 * raw model answer). No shell, the key only through the environment, a hard time limit.
 */
export function runOpenAiReview(input: RunOpenAiInput): Promise<string> {
  const executable = input.command[0];
  if (!executable) throw new ReviewRunError("No command to run.");
  const args = buildCliArgs(input);
  const maxOutput = input.maxOutputBytes ?? 1_000_000;
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      env: childEnv(input.env),
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const out: Buffer[] = [];
    let outBytes = 0;
    let errTail = "";
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      action();
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(() =>
        reject(
          new ReviewRunError(
            `The OpenAI CLI timed out after ${Math.round(input.timeoutMs / 1000)}s.`,
          ),
        ),
      );
    }, input.timeoutMs);
    child.stdout.on("data", (chunk: Buffer) => {
      outBytes += chunk.length;
      if (outBytes <= maxOutput) out.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      errTail = (errTail + chunk.toString("utf8")).slice(-2_000);
    });
    child.on("error", (error) =>
      finish(() =>
        reject(
          new ReviewRunError(
            `Could not start the OpenAI CLI: ${error.message}`,
          ),
        ),
      ),
    );
    child.on("close", (code) =>
      finish(() => {
        if (code !== 0) {
          reject(
            new ReviewRunError(
              `The OpenAI CLI exited with code ${code}. ${errTail.trim()}`.trim(),
            ),
          );
        } else if (outBytes > maxOutput) {
          reject(new ReviewRunError("The model answer is too large."));
        } else {
          resolve(Buffer.concat(out).toString("utf8"));
        }
      }),
    );
  });
}
