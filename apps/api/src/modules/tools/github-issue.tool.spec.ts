import { describe, expect, it, vi } from 'vitest';
import { GhNotInstalledError, GhTimeoutError } from './github-cli.js';
import {
  createIssueQuota,
  githubCreateIssue,
  githubCreateIssueInputSchema,
  GithubIssueError,
  readGithubIssueConfig,
  type GithubIssueConfig,
  type GithubIssueDeps,
} from './github-issue.tool.js';
import type { ToolContext } from './tool-context.js';

const REPO = 'acme/widgets';

const config = (
  overrides: Partial<GithubIssueConfig> = {},
): GithubIssueConfig => ({
  enabled: true,
  repo: REPO,
  maxPerRun: 3,
  timeoutMs: 30_000,
  originLabel: 'almanac-agent',
  ...overrides,
});

const context = (overrides: Partial<ToolContext> = {}): ToolContext =>
  ({
    agentId: 'agent-1',
    agentName: 'Triage bot',
    issueQuota: createIssueQuota(),
    memory: {},
    ...overrides,
  }) as ToolContext;

type Call = { args: string[]; input?: string };
type Reply = { exitCode?: number | null; stdout?: string; stderr?: string };

/**
 * A stand-in for the GitHub CLI. `replies` maps the sub-command ("issue list",
 * "label list", "label create", "issue create") to what it answers; a value
 * can also be a function or an Error to throw.
 */
function fakeGh(
  replies: Partial<
    Record<string, Reply | Error | ((call: Call) => Reply | Error)>
  > = {},
) {
  const calls: Call[] = [];
  const logs: string[] = [];
  const defaults: Record<string, Reply> = {
    'issue list': { stdout: '[]' },
    'label list': { stdout: JSON.stringify([{ name: 'bug' }]) },
    'label create': { stdout: '' },
    'issue create': { stdout: `https://github.com/${REPO}/issues/42\n` },
  };
  const deps: GithubIssueDeps = {
    run: vi.fn(async (args, options) => {
      const call: Call = {
        args,
        ...(options.input !== undefined ? { input: options.input } : {}),
      };
      calls.push(call);
      const key = `${args[0]} ${args[1]}`;
      const entry = replies[key] ?? defaults[key];
      const reply = typeof entry === 'function' ? entry(call) : entry;
      if (reply instanceof Error) throw reply;
      return {
        exitCode: reply?.exitCode ?? 0,
        stdout: reply?.stdout ?? '',
        stderr: reply?.stderr ?? '',
      };
    }),
    log: (message) => logs.push(message),
  };
  return { deps, calls, logs };
}

const subcommands = (calls: Call[]) =>
  calls.map((call) => `${call.args[0]} ${call.args[1]}`);

async function failure(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(GithubIssueError);
    return (error as Error).message;
  }
  throw new Error('expected the tool to fail');
}

describe('githubCreateIssue', () => {
  it('creates the issue in the configured repository and returns number, URL and title (CA1)', async () => {
    const { deps, calls, logs } = fakeGh();
    const result = await githubCreateIssue(
      { title: '  Fix the login  ', body: 'It fails.', labels: ['bug'] },
      context(),
      config(),
      deps,
    );
    expect(result).toEqual({
      created: true,
      number: 42,
      url: `https://github.com/${REPO}/issues/42`,
      title: 'Fix the login',
    });
    expect(subcommands(calls)).toEqual([
      'issue list',
      'label list',
      'label create',
      'issue create',
    ]);
    // The repository is always the configured one, in every call.
    for (const call of calls) {
      expect(call.args[call.args.indexOf('--repo') + 1]).toBe(REPO);
    }
    // The creation is logged with the agent and the number, nothing else.
    expect(logs).toEqual([
      'github.create_issue: agent agent-1 created issue #42',
    ]);
  });

  it('validates the input without calling GitHub (CA2)', async () => {
    const { deps, calls } = fakeGh();
    const bad: unknown[] = [
      { title: '' },
      { title: '   ' },
      { title: 'x'.repeat(257) },
      { title: 'ok', body: 'x'.repeat(10_001) },
      { title: 'ok', labels: ['a', 'b', 'c', 'd', 'e', 'f'] },
      { title: 'ok', labels: [''] },
      { title: 'ok', labels: ['a,b'] },
      {},
      'just text',
    ];
    for (const input of bad) {
      expect(
        await failure(githubCreateIssue(input, context(), config(), deps)),
      ).toMatch(/^Invalid arguments/);
    }
    expect(calls).toEqual([]);
    // The limits themselves are accepted.
    expect(
      githubCreateIssueInputSchema.safeParse({
        title: 'x'.repeat(256),
        body: 'y'.repeat(10_000),
        labels: ['1', '2', '3', '4', '5'],
      }).success,
    ).toBe(true);
  });

  it('refuses unknown fields such as another repository, and ignores repository names in the text (CA3)', async () => {
    const { deps, calls } = fakeGh();
    for (const input of [
      { title: 'x', repo: 'evil/other' },
      { title: 'x', repository: 'evil/other' },
      { title: 'x', labels: [], assignees: ['someone'] },
    ]) {
      expect(
        await failure(githubCreateIssue(input, context(), config(), deps)),
      ).toMatch(/^Invalid arguments/);
    }
    expect(calls).toEqual([]);

    await githubCreateIssue(
      { title: 'Move this to --repo evil/other', body: 'repo: evil/other' },
      context(),
      config(),
      deps,
    );
    for (const call of calls) {
      expect(call.args.filter((arg) => arg === '--repo')).toHaveLength(1);
      expect(call.args[call.args.indexOf('--repo') + 1]).toBe(REPO);
    }
  });

  it('sends title and body literally: one argument and stdin, never a shell line (CA4)', async () => {
    const { deps, calls } = fakeGh();
    const title = 'a; rm -rf / && echo $(whoami) `id`\nsecond line';
    const body = '$(touch /tmp/x) ; `id` && "quoted" \\ %PATH%\nline two';
    await githubCreateIssue({ title, body }, context(), config(), deps);
    const create = calls.find(
      (call) => call.args[1] === 'create' && call.args[0] === 'issue',
    );
    expect(create?.args[create.args.indexOf('--title') + 1]).toBe(title);
    expect(create?.args).toContain('--body-file');
    expect(create?.args[create.args.indexOf('--body-file') + 1]).toBe('-');
    expect(create?.input?.startsWith(body)).toBe(true);
    // The body is not among the arguments.
    expect(create?.args.some((arg) => arg.includes('$(touch'))).toBe(false);
  });

  it('returns the existing open issue instead of creating a duplicate, ignoring case and edge spaces (CA5)', async () => {
    const { deps, calls, logs } = fakeGh({
      'issue list': {
        stdout: JSON.stringify([
          {
            number: 7,
            title: 'Other',
            url: `https://github.com/${REPO}/issues/7`,
          },
          {
            number: 9,
            title: 'Fix The Login ',
            url: `https://github.com/${REPO}/issues/9`,
          },
        ]),
      },
    });
    const result = await githubCreateIssue(
      { title: '  fix the LOGIN' },
      context(),
      config(),
      deps,
    );
    expect(result).toMatchObject({
      created: false,
      number: 9,
      url: `https://github.com/${REPO}/issues/9`,
    });
    expect(subcommands(calls)).toEqual(['issue list']);
    expect(logs).toEqual([]);
  });

  it('only looks at open issues when checking for duplicates (CA5)', async () => {
    const { deps, calls } = fakeGh();
    await githubCreateIssue({ title: 'Anything' }, context(), config(), deps);
    const list = calls[0]?.args ?? [];
    expect(list[list.indexOf('--state') + 1]).toBe('open');
  });

  it('does not duplicate inside one run even when GitHub has not indexed the new issue yet (CA5)', async () => {
    const { deps, calls } = fakeGh();
    const ctx = context();
    await githubCreateIssue({ title: 'Same title' }, ctx, config(), deps);
    const before = calls.length;
    const again = await githubCreateIssue(
      { title: 'SAME title ' },
      ctx,
      config(),
      deps,
    );
    expect(again).toMatchObject({ created: false, number: 42 });
    expect(calls).toHaveLength(before);
    expect(ctx.issueQuota?.created).toBe(1);
  });

  it('stops at the limit per run without calling GitHub (CA6)', async () => {
    const { deps, calls } = fakeGh();
    const ctx = context();
    const settings = config({ maxPerRun: 2 });
    await githubCreateIssue({ title: 'one' }, ctx, settings, deps);
    await githubCreateIssue({ title: 'two' }, ctx, settings, deps);
    const before = calls.length;
    expect(
      await failure(githubCreateIssue({ title: 'three' }, ctx, settings, deps)),
    ).toMatch(/limit per run reached \(2\)/);
    expect(calls).toHaveLength(before);
  });

  it('counts per run: a new run starts again from zero (CA6)', async () => {
    const { deps } = fakeGh();
    const settings = config({ maxPerRun: 1 });
    await githubCreateIssue({ title: 'one' }, context(), settings, deps);
    await expect(
      githubCreateIssue({ title: 'two' }, context(), settings, deps),
    ).resolves.toMatchObject({ created: true });
  });

  it('does not count duplicates or failed attempts against the limit (CA6)', async () => {
    const ctx = context();
    const settings = config({ maxPerRun: 1 });
    const failing = fakeGh({ 'issue create': { exitCode: 1, stderr: 'boom' } });
    await failure(
      githubCreateIssue({ title: 'one' }, ctx, settings, failing.deps),
    );
    expect(ctx.issueQuota?.created).toBe(0);
    const { deps } = fakeGh();
    await expect(
      githubCreateIssue({ title: 'one' }, ctx, settings, deps),
    ).resolves.toMatchObject({ created: true });
  });

  it('refuses to run without the run quota, so the limit cannot be skipped (CA6)', async () => {
    const { deps, calls } = fakeGh();
    expect(
      await failure(
        githubCreateIssue({ title: 'x' }, undefined, config(), deps),
      ),
    ).toMatch(/inside an agent run/);
    expect(
      await failure(
        githubCreateIssue(
          { title: 'x' },
          { agentId: 'a', memory: {} } as ToolContext,
          config(),
          deps,
        ),
      ),
    ).toMatch(/inside an agent run/);
    expect(calls).toEqual([]);
  });

  it('is refused when the operator did not enable it, or the repository is misconfigured (CA10)', async () => {
    const { deps, calls } = fakeGh();
    expect(
      await failure(
        githubCreateIssue(
          { title: 'x' },
          context(),
          config({ enabled: false }),
          deps,
        ),
      ),
    ).toMatch(/not enabled on this server/);
    expect(
      await failure(
        githubCreateIssue(
          { title: 'x' },
          context(),
          config({ repo: undefined }),
          deps,
        ),
      ),
    ).toMatch(/GITHUB_ISSUES_REPO/);
    expect(calls).toEqual([]);
  });

  it('refuses text that looks like a credential before calling GitHub', async () => {
    const { deps, calls } = fakeGh();
    const message = await failure(
      githubCreateIssue(
        { title: 'Leak', body: 'api_key = abcdefghij1234567890' },
        context(),
        config(),
        deps,
      ),
    );
    expect(message).toMatch(/credential/);
    expect(message).not.toContain('abcdefghij');
    expect(calls).toEqual([]);
  });

  describe('failures (CA7, CA8)', () => {
    const SECRET = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
    const LEAKS = [
      SECRET,
      'C:\\Users\\operator',
      '/home/operator',
      'Traceback',
    ];

    const expectSafe = (message: string) => {
      for (const leak of LEAKS) expect(message).not.toContain(leak);
    };

    it('reports a missing CLI', async () => {
      const { deps } = fakeGh({ 'issue list': new GhNotInstalledError() });
      const message = await failure(
        githubCreateIssue({ title: 'x' }, context(), config(), deps),
      );
      expect(message).toMatch(/GitHub CLI is not installed/);
    });

    it.each([
      [
        'the real gh 2.31 output with an invalid token',
        'HTTP 401: Requires authentication (https://api.github.com/graphql)\nTry authenticating with:  gh auth login',
      ],
      [
        'not logged in',
        'You are not logged into any GitHub hosts. To log in, run: gh auth login',
      ],
      [
        'an invalid token',
        `HTTP 401: Bad credentials (https://api.github.com/graphql) token ${SECRET} C:\\Users\\operator`,
      ],
      [
        'an expired token',
        'The token in /home/operator/.config/gh/hosts.yml is invalid.',
      ],
    ])(
      'reports %s as not authenticated, without the raw output',
      async (_name, stderr) => {
        const { deps } = fakeGh({ 'issue list': { exitCode: 1, stderr } });
        const message = await failure(
          githubCreateIssue({ title: 'x' }, context(), config(), deps),
        );
        expect(message).toMatch(/GitHub CLI is not authenticated/);
        expectSafe(message);
      },
    );

    it('keeps the run usable after a failure: the same context can try again', async () => {
      const ctx = context();
      const bad = fakeGh({
        'issue list': { exitCode: 1, stderr: 'gh auth login' },
      });
      await failure(githubCreateIssue({ title: 'x' }, ctx, config(), bad.deps));
      const good = fakeGh();
      await expect(
        githubCreateIssue({ title: 'x' }, ctx, config(), good.deps),
      ).resolves.toMatchObject({ created: true });
    });

    it('ignores a label that does not exist, creates the issue and reports it', async () => {
      const { deps, calls } = fakeGh();
      const result = await githubCreateIssue(
        { title: 'x', labels: ['bug', 'does-not-exist'] },
        context(),
        config(),
        deps,
      );
      expect(result).toMatchObject({
        created: true,
        ignoredLabels: ['does-not-exist'],
      });
      const create = calls.find(
        (c) => c.args[1] === 'create' && c.args[0] === 'issue',
      );
      expect(create?.args).not.toContain('does-not-exist');
      expect(create?.args).toContain('bug');
    });

    it('matches labels without regard to case', async () => {
      const { deps } = fakeGh();
      await expect(
        githubCreateIssue(
          { title: 'x', labels: ['BUG'] },
          context(),
          config(),
          deps,
        ),
      ).resolves.toMatchObject({ created: true });
    });

    it.each([
      [
        'no permission',
        'HTTP 403: Resource not accessible by personal access token',
        /no permission/,
      ],
      [
        'a missing repository',
        `GraphQL: Could not resolve to a Repository with the name 'acme/widgets'. ${'C:\\Users\\operator'}`,
        /no permission/,
      ],
      [
        'a rate limit',
        'HTTP 403: API rate limit exceeded for user ID 1',
        /rate limit/,
      ],
      [
        'a network error',
        'error connecting to api.github.com: dial tcp: lookup api.github.com: no such host',
        /network error/,
      ],
      [
        'an unknown failure',
        'Traceback (most recent call last): weird /home/operator',
        /^GitHub request failed\.$/,
      ],
    ])(
      'reports %s with a general reason only',
      async (_name, stderr, expected) => {
        const { deps } = fakeGh({ 'issue create': { exitCode: 1, stderr } });
        const message = await failure(
          githubCreateIssue({ title: 'x' }, context(), config(), deps),
        );
        expect(message).toMatch(expected);
        expectSafe(message);
        expect(message).not.toContain(stderr);
      },
    );

    it('reports a timeout and a run abort', async () => {
      const slow = fakeGh({ 'issue list': new GhTimeoutError('timeout') });
      expect(
        await failure(
          githubCreateIssue({ title: 'x' }, context(), config(), slow.deps),
        ),
      ).toMatch(/did not answer in time/);
      const aborted = fakeGh({ 'issue list': new GhTimeoutError('aborted') });
      expect(
        await failure(
          githubCreateIssue({ title: 'x' }, context(), config(), aborted.deps),
        ),
      ).toMatch(/run time limit reached/);
    });

    it('passes the abort signal of the run and a bounded timeout to the CLI', async () => {
      const controller = new AbortController();
      const { deps } = fakeGh();
      await githubCreateIssue(
        { title: 'x' },
        context({ signal: controller.signal }),
        config({ timeoutMs: 5000 }),
        deps,
      );
      const options = vi.mocked(deps.run).mock.calls[0]?.[1];
      expect(options?.signal).toBe(controller.signal);
      expect(options?.timeoutMs).toBeLessThanOrEqual(5000);
    });

    it('never writes the CLI output into the log', async () => {
      const { deps, logs } = fakeGh({
        'issue create': { exitCode: 1, stderr: `token ${SECRET}` },
      });
      await failure(
        githubCreateIssue({ title: 'x' }, context(), config(), deps),
      );
      expect(JSON.stringify(logs)).not.toContain(SECRET);
    });

    it('does not trust an unexpected answer from GitHub', async () => {
      const wrongRepo = fakeGh({
        'issue create': { stdout: 'https://github.com/evil/other/issues/5\n' },
      });
      expect(
        await failure(
          githubCreateIssue(
            { title: 'x' },
            context(),
            config(),
            wrongRepo.deps,
          ),
        ),
      ).toMatch(/unexpected response/);
      const garbage = fakeGh({ 'issue list': { stdout: 'not json' } });
      expect(
        await failure(
          githubCreateIssue({ title: 'y' }, context(), config(), garbage.deps),
        ),
      ).toMatch(/unexpected response/);
    });
  });

  describe('origin mark (CA9)', () => {
    it('creates the origin label when it is missing and applies it', async () => {
      const { deps, calls } = fakeGh();
      await githubCreateIssue(
        { title: 'x', labels: ['bug'] },
        context(),
        config({ originLabel: 'agent-made' }),
        deps,
      );
      const create = calls.find(
        (call) => call.args[0] === 'label' && call.args[1] === 'create',
      );
      expect(create?.args[2]).toBe('agent-made');
      expect(create?.args).not.toContain('--force');
      const issue = calls.find(
        (call) => call.args[0] === 'issue' && call.args[1] === 'create',
      );
      const labels = (issue?.args ?? []).flatMap((arg, index, all) =>
        arg === '--label' ? [all[index + 1]] : [],
      );
      expect(labels).toEqual(['bug', 'agent-made']);
    });

    it('does not touch the origin label when it already exists, and does not repeat it', async () => {
      const { deps, calls } = fakeGh({
        'label list': {
          stdout: JSON.stringify([{ name: 'almanac-agent' }, { name: 'bug' }]),
        },
      });
      await githubCreateIssue(
        { title: 'x', labels: ['Almanac-Agent', 'bug', 'BUG'] },
        context(),
        config(),
        deps,
      );
      expect(subcommands(calls)).not.toContain('label create');
      const issue = calls.find(
        (call) => call.args[0] === 'issue' && call.args[1] === 'create',
      );
      const labels = (issue?.args ?? []).flatMap((arg, index, all) =>
        arg === '--label' ? [all[index + 1]] : [],
      );
      expect(labels).toEqual(['bug', 'almanac-agent']);
    });

    it('accepts a label that somebody created between the check and the creation', async () => {
      const { deps } = fakeGh({
        'label create': {
          exitCode: 1,
          stderr:
            'HTTP 422: Validation Failed (already_exists) label already exists',
        },
      });
      await expect(
        githubCreateIssue({ title: 'x' }, context(), config(), deps),
      ).resolves.toMatchObject({ created: true });
    });

    it('stops when the origin label cannot be created, before the issue', async () => {
      const { deps, calls } = fakeGh({
        'label create': {
          exitCode: 1,
          stderr: 'HTTP 403: Resource not accessible',
        },
      });
      await failure(
        githubCreateIssue({ title: 'x' }, context(), config(), deps),
      );
      expect(subcommands(calls)).not.toContain('issue create');
    });

    it('writes which agent created the issue in the body, in plain characters', async () => {
      const { deps, calls } = fakeGh();
      await githubCreateIssue(
        { title: 'x', body: 'Details.' },
        context({
          agentId: 'agent-77',
          agentName: '@everyone <script>Bot</script>\n# hi',
        }),
        config(),
        deps,
      );
      const body =
        calls.find(
          (call) => call.args[1] === 'create' && call.args[0] === 'issue',
        )?.input ?? '';
      expect(body).toContain('Details.');
      expect(body).toContain('(agent-77)');
      expect(body).toMatch(/Created by agent "[A-Za-z0-9 _.-]+"/);
      expect(body).not.toContain('@');
      expect(body).not.toContain('<');
      expect(body.split('\n').filter((line) => line.startsWith('#'))).toEqual(
        [],
      );
    });

    it('writes the footer even when the agent sent no body', async () => {
      const { deps, calls } = fakeGh();
      await githubCreateIssue({ title: 'x' }, context(), config(), deps);
      const body =
        calls.find(
          (call) => call.args[1] === 'create' && call.args[0] === 'issue',
        )?.input ?? '';
      expect(body).toContain('Created by agent "Triage bot" (agent-1)');
    });
  });
});

describe('readGithubIssueConfig', () => {
  it('is off by default and defaults to the project repository', () => {
    expect(readGithubIssueConfig({})).toEqual({
      enabled: false,
      repo: 'LenitoArruda/almanac',
      maxPerRun: 3,
      timeoutMs: 30_000,
      originLabel: 'almanac-agent',
    });
  });

  it('only the word true turns it on', () => {
    for (const value of ['1', 'yes', 'on', '', 'false']) {
      expect(
        readGithubIssueConfig({ GITHUB_ISSUES_ENABLED: value }).enabled,
      ).toBe(false);
    }
    expect(
      readGithubIssueConfig({ GITHUB_ISSUES_ENABLED: ' TRUE ' }).enabled,
    ).toBe(true);
  });

  it('reads the settings and rejects a malformed repository or numbers', () => {
    expect(
      readGithubIssueConfig({
        GITHUB_ISSUES_REPO: 'acme/widgets',
        GITHUB_ISSUES_MAX_PER_RUN: '5',
        GITHUB_ISSUES_TIMEOUT_MS: '1000',
        GITHUB_ISSUES_ORIGIN_LABEL: 'robot',
      }),
    ).toMatchObject({
      repo: 'acme/widgets',
      maxPerRun: 5,
      timeoutMs: 1000,
      originLabel: 'robot',
    });
    for (const repo of [
      'acme',
      'a/b/c',
      'acme/wid gets',
      '--repo evil/x',
      'https://github.com/a/b',
    ]) {
      expect(
        readGithubIssueConfig({ GITHUB_ISSUES_REPO: repo }).repo,
      ).toBeUndefined();
    }
    expect(
      readGithubIssueConfig({
        GITHUB_ISSUES_MAX_PER_RUN: '0',
        GITHUB_ISSUES_TIMEOUT_MS: '-1',
      }),
    ).toMatchObject({ maxPerRun: 3, timeoutMs: 30_000 });
  });
});
