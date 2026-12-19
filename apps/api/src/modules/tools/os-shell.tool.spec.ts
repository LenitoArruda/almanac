import { describe, expect, it } from 'vitest';
import { osShell, osShellInputSchema } from './os-shell.tool.js';

const config = {
  allowlist: [],
  timeoutMs: 5000,
  maxOutputBytes: 20_000,
  cwd: undefined,
};

describe('os.shell tool', () => {
  it('rejects an empty command', () => {
    expect(osShellInputSchema.safeParse({ command: '  ' }).success).toBe(false);
  });

  it('returns stdout and exit code 0', async () => {
    const result = await osShell({ command: 'echo hello' }, config);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(/hello/);
  });

  it('returns a non-zero exit code instead of throwing', async () => {
    const result = await osShell({ command: 'exit 3' }, config);
    expect(result.exitCode).toBe(3);
  });

  it('truncates long output', async () => {
    const result = await osShell(
      { command: 'node -e "console.log(\'x\'.repeat(500))"' },
      { ...config, maxOutputBytes: 50 },
    );
    expect(result.truncated).toBe(true);
    expect(result.stdout.length).toBeLessThanOrEqual(50);
  });

  it('times out long commands', async () => {
    await expect(
      osShell(
        { command: 'node -e "setTimeout(()=>{},10000)"' },
        { ...config, timeoutMs: 300 },
      ),
    ).rejects.toThrow(/timed out/);
  });

  it('does not start when the run time limit already passed (spec 017, CA6)', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      osShell(
        { command: 'echo never' },
        config,
        process.env,
        controller.signal,
      ),
    ).rejects.toThrow(/run time limit/);
  });

  it('ends a running command when the run time limit hits (spec 017, CA6)', async () => {
    const controller = new AbortController();
    const started = Date.now();
    const pending = osShell(
      { command: 'node -e "setTimeout(()=>{},10000)"' },
      { ...config, timeoutMs: 8000 },
      process.env,
      controller.signal,
    );
    setTimeout(() => controller.abort(), 150);
    await expect(pending).rejects.toThrow(/run time limit/);
    expect(Date.now() - started).toBeLessThan(3000);
  });
});
