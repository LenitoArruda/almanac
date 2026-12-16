import { describe, expect, it } from 'vitest';
import {
  GhNotInstalledError,
  GhTimeoutError,
  ghEnv,
  runGh,
} from './github-cli.js';

// `node` stands in for the GitHub CLI: the real executor, with a real process
// and no shell, but nothing that talks to GitHub.
const ECHO = [
  '-e',
  [
    'let input = "";',
    'process.stdin.on("data", (c) => (input += c));',
    'process.stdin.on("end", () =>',
    '  console.log(JSON.stringify({ argv: process.argv.slice(1), input, env: process.env })),',
    ');',
  ].join(' '),
];

describe('runGh', () => {
  it('passes every argument and the body literally, with no shell (CA4)', async () => {
    const tricky = [
      'a; echo pwned && b',
      '$(whoami)',
      '`id`',
      'line one\nline two',
      '"quoted" \'single\' %PATH% \\ back',
      '--repo evil/other',
    ];
    const body = 'body $(touch x) ; `id`\nsecond line';
    const result = await runGh([...ECHO, ...tricky], {
      command: 'node',
      input: body,
      timeoutMs: 10_000,
    });
    expect(result.exitCode).toBe(0);
    const echoed = JSON.parse(result.stdout) as {
      argv: string[];
      input: string;
    };
    expect(echoed.argv).toEqual(tricky);
    expect(echoed.input).toBe(body);
  });

  it('returns the exit code and stderr of a failing CLI instead of throwing', async () => {
    const result = await runGh(
      ['-e', 'console.error("nope"); process.exit(3)'],
      { command: 'node', timeoutMs: 10_000 },
    );
    expect(result).toMatchObject({
      exitCode: 3,
      stderr: expect.stringContaining('nope'),
    });
  });

  it('reports a CLI that is not installed', async () => {
    await expect(
      runGh([], { command: 'gh-does-not-exist-020', timeoutMs: 5000 }),
    ).rejects.toBeInstanceOf(GhNotInstalledError);
  });

  it('kills the process on timeout', async () => {
    const started = Date.now();
    await expect(
      runGh(['-e', 'setTimeout(() => {}, 30000)'], {
        command: 'node',
        timeoutMs: 200,
      }),
    ).rejects.toMatchObject({ reason: 'timeout' });
    expect(Date.now() - started).toBeLessThan(5000);
  });

  it('ends the process when the run time limit aborts it, and never starts after it', async () => {
    const controller = new AbortController();
    const running = runGh(['-e', 'setTimeout(() => {}, 30000)'], {
      command: 'node',
      timeoutMs: 20_000,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 100);
    await expect(running).rejects.toBeInstanceOf(GhTimeoutError);
    await expect(
      runGh(['-e', ''], {
        command: 'node',
        timeoutMs: 5000,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ reason: 'aborted' });
  });
});

describe('ghEnv', () => {
  it('keeps what the CLI needs to sign in and drops the keys of the API', () => {
    const env = ghEnv({
      PATH: '/bin',
      APPDATA: 'C:\\Users\\x\\AppData\\Roaming',
      GH_TOKEN: 'token-for-the-cli',
      OPENAI_API_KEY: 'sk-fake-abcdefghijklmnopqrstuvwxyz',
      DATABASE_URL: 'postgres://fake',
    });
    expect(env).toMatchObject({
      PATH: '/bin',
      APPDATA: 'C:\\Users\\x\\AppData\\Roaming',
      GH_TOKEN: 'token-for-the-cli',
      GH_HOST: 'github.com',
      GH_PROMPT_DISABLED: '1',
    });
    expect(env).not.toHaveProperty('OPENAI_API_KEY');
    expect(env).not.toHaveProperty('DATABASE_URL');
  });

  it('does not let the environment point the CLI at another host', () => {
    expect(ghEnv({ GH_HOST: 'evil.example.com' }).GH_HOST).toBe('github.com');
  });
});
