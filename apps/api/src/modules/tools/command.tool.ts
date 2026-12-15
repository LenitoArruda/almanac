import { spawn } from 'node:child_process';
import { z } from 'zod';

export const runCommandInputSchema = z.object({
  command: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .describe('Program name to run, without a path, e.g. "ls" or "git"'),
  args: z
    .array(z.string().max(2000))
    .max(50)
    .default([])
    .describe('Arguments passed literally to the program (no shell parsing)'),
});

export type RunCommandInput = z.infer<typeof runCommandInputSchema>;

export type RunCommandResult = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  durationMs: number;
};

export type CommandToolConfig = {
  allowlist: string[];
  timeoutMs: number;
  maxOutputBytes: number;
  cwd: string | undefined;
};

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_OUTPUT_BYTES = 20_000;

/** Environment variables the child process may inherit (never API keys). */
const SAFE_ENV_KEYS = [
  'PATH',
  'Path',
  'SystemRoot',
  'HOME',
  'USERPROFILE',
  'LANG',
  'TMPDIR',
  'TEMP',
  'TMP',
];

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function readCommandToolConfig(
  env: NodeJS.ProcessEnv = process.env,
): CommandToolConfig {
  return {
    allowlist: (env.COMMAND_ALLOWLIST ?? '')
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean),
    timeoutMs: positiveInt(env.COMMAND_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
    maxOutputBytes: positiveInt(
      env.COMMAND_MAX_OUTPUT_BYTES,
      DEFAULT_MAX_OUTPUT_BYTES,
    ),
    cwd: env.COMMAND_CWD?.trim() || undefined,
  };
}

export function safeEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of SAFE_ENV_KEYS) {
    const value = env[key];
    if (value !== undefined) result[key] = value;
  }
  return result;
}

/**
 * Runs an allowlisted program without a shell. Non-zero exit codes are returned
 * to the agent; refusals, timeouts and spawn failures throw.
 */
export async function runCommand(
  input: RunCommandInput,
  config: CommandToolConfig = readCommandToolConfig(),
  env: NodeJS.ProcessEnv = process.env,
  signal?: AbortSignal,
): Promise<RunCommandResult> {
  const { command, args } = input;
  // Bare program names only: a path would bypass the allowlist.
  if (/[\\/]/.test(command) || !config.allowlist.includes(command)) {
    throw new Error(`Command not allowed: ${command}`);
  }

  // The run's time limit (spec 017, CA6): never start a process after it, and
  // end the running one when it hits.
  if (signal?.aborted)
    throw new Error('Command aborted: run time limit reached');

  const startedAt = Date.now();
  return new Promise<RunCommandResult>((resolve, reject) => {
    const child = spawn(command, args, {
      shell: false,
      cwd: config.cwd,
      env: safeEnv(env),
      windowsHide: true,
    });

    let stdout = '';
    let stderr = '';
    let truncated = false;
    let timedOut = false;

    const append = (current: string, chunk: Buffer): string => {
      if (current.length >= config.maxOutputBytes) {
        truncated = true;
        return current;
      }
      const next = current + chunk.toString('utf8');
      if (next.length > config.maxOutputBytes) {
        truncated = true;
        return next.slice(0, config.maxOutputBytes);
      }
      return next;
    };

    let aborted = false;
    const onAbort = () => {
      aborted = true;
      child.kill('SIGKILL');
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, config.timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      stdout = append(stdout, chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = append(stderr, chunk);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(new Error(`Could not run command: ${error.message}`));
    });
    child.on('close', (exitCode) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (aborted) {
        reject(new Error('Command aborted: run time limit reached'));
        return;
      }
      if (timedOut) {
        reject(new Error(`Command timed out after ${config.timeoutMs} ms`));
        return;
      }
      resolve({
        exitCode,
        stdout,
        stderr,
        truncated,
        durationMs: Date.now() - startedAt,
      });
    });
  });
}
