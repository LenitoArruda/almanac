import { spawn } from 'node:child_process';
import { safeEnv } from './command.tool.js';

/** What the GitHub CLI printed and how it ended. Never shown to agents or logs as is. */
export type GhResult = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
};

export type GhRunOptions = {
  /** Written to the standard input of the CLI (used for the issue body). */
  input?: string;
  /** Aborted when the run reaches its time limit (spec 017, CA6). */
  signal?: AbortSignal;
  /** The call is ended after this time. */
  timeoutMs: number;
  /** Program to run; only tests change it, to stand in for the CLI. */
  command?: string;
};

/** The GitHub CLI is not installed (or not on the PATH of the API process). */
export class GhNotInstalledError extends Error {
  constructor() {
    super('GitHub CLI is not installed');
    this.name = 'GhNotInstalledError';
  }
}

/** The CLI did not answer in time, or the run's time limit ended the call. */
export class GhTimeoutError extends Error {
  constructor(readonly reason: 'timeout' | 'aborted') {
    super(
      reason === 'timeout'
        ? 'GitHub CLI timed out'
        : 'GitHub CLI call aborted: run time limit reached',
    );
    this.name = 'GhTimeoutError';
  }
}

/**
 * Environment variables the CLI needs to find its session (config directory)
 * or the token the operator gave it, on top of the safe list of the other
 * process tools. Provider keys and the database URL are never inherited.
 */
const GH_ENV_KEYS = [
  'APPDATA',
  'LOCALAPPDATA',
  'XDG_CONFIG_HOME',
  'GH_CONFIG_DIR',
  'GH_TOKEN',
  'GITHUB_TOKEN',
];

const MAX_OUTPUT_CHARS = 200_000;

export function ghEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const result = safeEnv(env);
  for (const key of GH_ENV_KEYS) {
    const value = env[key];
    if (value !== undefined) result[key] = value;
  }
  // Always github.com, never interactive, no colour codes in what we parse.
  result.GH_HOST = 'github.com';
  result.GH_PROMPT_DISABLED = '1';
  result.GH_NO_UPDATE_NOTIFIER = '1';
  result.NO_COLOR = '1';
  return result;
}

/**
 * Runs the GitHub CLI without a shell: every argument is one element of the
 * argument vector and the body travels on the standard input, so nothing the
 * agent wrote is ever interpreted. Resolves with the output whatever the exit
 * code is; a missing CLI, a timeout and an abort throw.
 */
export function runGh(
  args: string[],
  options: GhRunOptions,
  env: NodeJS.ProcessEnv = process.env,
): Promise<GhResult> {
  const { input, signal, timeoutMs, command = 'gh' } = options;
  if (signal?.aborted) return Promise.reject(new GhTimeoutError('aborted'));

  return new Promise<GhResult>((resolve, reject) => {
    const child = spawn(command, args, {
      shell: false,
      env: ghEnv(env),
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      action();
    };
    const stop = (error: Error) => {
      child.kill('SIGKILL');
      finish(() => reject(error));
    };
    const onAbort = () => stop(new GhTimeoutError('aborted'));
    const timer = setTimeout(
      () => stop(new GhTimeoutError('timeout')),
      timeoutMs,
    );
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.length < MAX_OUTPUT_CHARS) stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < MAX_OUTPUT_CHARS) stderr += chunk.toString('utf8');
    });
    child.on('error', (error: NodeJS.ErrnoException) => {
      finish(() =>
        reject(
          error.code === 'ENOENT'
            ? new GhNotInstalledError()
            : new Error('GitHub CLI could not be started'),
        ),
      );
    });
    child.on('close', (exitCode) => {
      finish(() => resolve({ exitCode, stdout, stderr }));
    });
    // A CLI that exits before reading the body closes the pipe: not an error here.
    child.stdin.on('error', () => undefined);
    child.stdin.end(input ?? '');
  });
}
