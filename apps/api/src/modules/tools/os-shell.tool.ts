import { spawn } from 'node:child_process';
import { z } from 'zod';
import {
  readCommandToolConfig,
  safeEnv,
  type CommandToolConfig,
} from './command.tool.js';

export const osShellInputSchema = z.object({
  command: z
    .string()
    .trim()
    .min(1)
    .max(4000)
    .describe(
      'Shell command line to execute on the API host, e.g. "git status" or "ls -la"',
    ),
});

export type OsShellInput = z.infer<typeof osShellInputSchema>;

export type OsShellResult = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  truncated: boolean;
  durationMs: number;
};

/** Kills the shell and everything it started. */
function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(pid), '/t', '/f'], {
        windowsHide: true,
        stdio: 'ignore',
      });
    } else {
      process.kill(-pid, 'SIGKILL');
    }
  } catch {
    // already gone
  }
}

/**
 * Runs a command line through the host shell (cmd.exe on Windows, /bin/sh
 * elsewhere). Unlike run_command there is no allowlist: access is controlled by
 * enabling the tool on an agent and by plan approval. Timeout, output cap and
 * working directory come from the COMMAND_* settings. Non-zero exit codes are
 * returned to the agent; timeouts and spawn failures throw.
 */
export async function osShell(
  input: OsShellInput,
  config: CommandToolConfig = readCommandToolConfig(),
  env: NodeJS.ProcessEnv = process.env,
  signal?: AbortSignal,
): Promise<OsShellResult> {
  // The run's time limit (spec 017, CA6): never start a process after it, and
  // end the running one, with its children, when it hits.
  if (signal?.aborted) {
    throw new Error('Shell command aborted: run time limit reached');
  }
  const startedAt = Date.now();
  return new Promise<OsShellResult>((resolve, reject) => {
    const child = spawn(input.command, {
      shell: true,
      cwd: config.cwd,
      env: safeEnv(env),
      windowsHide: true,
      detached: process.platform !== 'win32',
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

    const onAbort = () => {
      timedOut = true;
      killTree(child.pid);
      child.kill('SIGKILL');
      reject(new Error('Shell command aborted: run time limit reached'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
      child.kill('SIGKILL');
      // Do not wait for grandchildren that may hold the pipes open.
      reject(new Error(`Shell command timed out after ${config.timeoutMs} ms`));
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
      reject(new Error(`Could not run shell command: ${error.message}`));
    });
    child.on('close', (exitCode) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (timedOut) return;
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
