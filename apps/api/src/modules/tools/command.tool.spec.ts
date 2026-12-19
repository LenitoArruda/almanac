import { describe, expect, it } from 'vitest';
import {
  readCommandToolConfig,
  runCommand,
  type CommandToolConfig,
} from './command.tool.js';

const node = 'node';
const config = (
  overrides: Partial<CommandToolConfig> = {},
): CommandToolConfig => ({
  allowlist: [node],
  timeoutMs: 5000,
  maxOutputBytes: 20000,
  cwd: undefined,
  ...overrides,
});

describe('runCommand', () => {
  it('runs an allowlisted program and returns output and exit code', async () => {
    const result = await runCommand(
      { command: node, args: ['-e', 'console.log("hi")'] },
      config(),
    );
    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toBe('hi');
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('refuses programs outside the allowlist, including an empty one', async () => {
    await expect(
      runCommand({ command: 'ls', args: [] }, config()),
    ).rejects.toThrow('Command not allowed');
    await expect(
      runCommand({ command: node, args: [] }, config({ allowlist: [] })),
    ).rejects.toThrow('Command not allowed');
  });

  it('refuses paths so the allowlist cannot be bypassed', async () => {
    await expect(
      runCommand(
        { command: './node', args: [] },
        config({ allowlist: ['./node'] }),
      ),
    ).rejects.toThrow('Command not allowed');
  });

  it('passes shell metacharacters as literal arguments', async () => {
    const result = await runCommand(
      {
        command: node,
        args: ['-e', 'console.log(process.argv[1])', 'a; echo pwned && b'],
      },
      config(),
    );
    expect(result.stdout.trim()).toBe('a; echo pwned && b');
  });

  it('kills the process on timeout', async () => {
    await expect(
      runCommand(
        { command: node, args: ['-e', 'setTimeout(()=>{}, 10000)'] },
        config({ timeoutMs: 200 }),
      ),
    ).rejects.toThrow('timed out');
  });

  it('kills the child process when the run time limit aborts it (spec 017, CA6)', async () => {
    const controller = new AbortController();
    const started = Date.now();
    const running = runCommand(
      { command: node, args: ['-e', 'setTimeout(()=>{}, 30000)'] },
      config({ timeoutMs: 20000 }),
      process.env,
      controller.signal,
    );
    setTimeout(() => controller.abort(), 100);
    await expect(running).rejects.toThrow('run time limit reached');
    // Ended by the abort, nowhere near the process or tool timeout.
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('does not start a process after the run time limit', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      runCommand(
        { command: node, args: ['-e', 'console.log(1)'] },
        config(),
        process.env,
        controller.signal,
      ),
    ).rejects.toThrow('run time limit reached');
  });

  it('truncates long output and flags it', async () => {
    const result = await runCommand(
      { command: node, args: ['-e', 'console.log("x".repeat(500))'] },
      config({ maxOutputBytes: 50 }),
    );
    expect(result.truncated).toBe(true);
    expect(result.stdout.length).toBe(50);
  });

  it('returns non-zero exit codes with stderr instead of throwing', async () => {
    const result = await runCommand(
      { command: node, args: ['-e', 'console.error("boom"); process.exit(3)'] },
      config(),
    );
    expect(result.exitCode).toBe(3);
    expect(result.stderr).toContain('boom');
  });

  it('does not expose secrets to the child process', async () => {
    const env = { ...process.env, OPENAI_API_KEY: 'sk-secret' };
    const result = await runCommand(
      {
        command: node,
        args: ['-e', 'console.log(String(process.env.OPENAI_API_KEY))'],
      },
      config(),
      env,
    );
    expect(result.stdout.trim()).toBe('undefined');
  });
});

describe('readCommandToolConfig', () => {
  it('parses env with safe defaults', () => {
    expect(readCommandToolConfig({})).toEqual({
      allowlist: [],
      timeoutMs: 15000,
      maxOutputBytes: 20000,
      cwd: undefined,
    });
    expect(
      readCommandToolConfig({
        COMMAND_ALLOWLIST: ' ls, git ,,',
        COMMAND_TIMEOUT_MS: '1000',
        COMMAND_MAX_OUTPUT_BYTES: 'abc',
        COMMAND_CWD: '/tmp',
      }),
    ).toEqual({
      allowlist: ['ls', 'git'],
      timeoutMs: 1000,
      maxOutputBytes: 20000,
      cwd: '/tmp',
    });
  });
});
