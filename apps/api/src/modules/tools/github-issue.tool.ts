import { Logger } from '@nestjs/common';
import { z } from 'zod';
import { detectCredentials } from '../agents/guardrails.js';
import {
  GhNotInstalledError,
  GhTimeoutError,
  runGh,
  type GhResult,
  type GhRunOptions,
} from './github-cli.js';
import type { ToolContext } from './tool-context.js';

export const TITLE_MAX_CHARS = 256;
export const BODY_MAX_CHARS = 10_000;
export const LABELS_MAX = 5;
const LABEL_MAX_CHARS = 50;

const DEFAULT_REPO = 'LenitoArruda/almanac';
const DEFAULT_MAX_PER_RUN = 3;
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_ORIGIN_LABEL = 'almanac-agent';
const ORIGIN_LABEL_DESCRIPTION = 'Created by an Almanac agent';
const ORIGIN_LABEL_COLOR = '5319e7';

/** Strict: a field the tool does not know (for instance `repo`) is refused, never ignored. */
export const githubCreateIssueInputSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1)
      .max(TITLE_MAX_CHARS)
      .describe(`Issue title, 1 to ${TITLE_MAX_CHARS} characters`),
    body: z
      .string()
      .max(BODY_MAX_CHARS)
      .optional()
      .describe(`Issue body in Markdown, up to ${BODY_MAX_CHARS} characters`),
    labels: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .max(LABEL_MAX_CHARS)
          .regex(/^[^,\r\n]+$/),
      )
      .max(LABELS_MAX)
      .optional()
      .describe(
        `Up to ${LABELS_MAX} labels that already exist in the repository`,
      ),
  })
  .strict();

export type GithubCreateIssueInput = z.infer<
  typeof githubCreateIssueInputSchema
>;

export type GithubIssueRef = { number: number; url: string; title: string };

export type GithubCreateIssueResult =
  | ({ created: true; ignoredLabels?: string[] } & GithubIssueRef)
  | ({ created: false; reason: string } & GithubIssueRef);

export type GithubIssueConfig = {
  enabled: boolean;
  /** `owner/name`; `undefined` when the configured value is not in that shape. */
  repo: string | undefined;
  maxPerRun: number;
  timeoutMs: number;
  originLabel: string;
};

/** What one run has created so far: the limit and the in-run duplicate check live here. */
export type IssueQuota = {
  created: number;
  titles: Map<string, GithubIssueRef>;
};

export function createIssueQuota(): IssueQuota {
  return { created: 0, titles: new Map() };
}

/** A failure with a message that is safe to show to the agent and to write in logs. */
export class GithubIssueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GithubIssueError';
  }
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** Reads the operator's settings. The tool is off unless `GITHUB_ISSUES_ENABLED=true`. */
export function readGithubIssueConfig(
  env: NodeJS.ProcessEnv = process.env,
): GithubIssueConfig {
  const repo = env.GITHUB_ISSUES_REPO?.trim() || DEFAULT_REPO;
  const originLabel =
    env.GITHUB_ISSUES_ORIGIN_LABEL?.trim() || DEFAULT_ORIGIN_LABEL;
  return {
    enabled: env.GITHUB_ISSUES_ENABLED?.trim().toLowerCase() === 'true',
    repo: REPO_PATTERN.test(repo) ? repo : undefined,
    maxPerRun: positiveInt(env.GITHUB_ISSUES_MAX_PER_RUN, DEFAULT_MAX_PER_RUN),
    timeoutMs: positiveInt(env.GITHUB_ISSUES_TIMEOUT_MS, DEFAULT_TIMEOUT_MS),
    originLabel: /^[^,\r\n]+$/.test(originLabel)
      ? originLabel
      : DEFAULT_ORIGIN_LABEL,
  };
}

export type GithubIssueDeps = {
  run: (args: string[], options: GhRunOptions) => Promise<GhResult>;
  log: (message: string) => void;
};

const logger = new Logger('GithubCreateIssueTool');
const defaultDeps: GithubIssueDeps = {
  run: (args, options) => runGh(args, options),
  log: (message) => logger.log(message),
};

const normalizeTitle = (title: string) => title.trim().toLowerCase();

/** Maps what the CLI said to one fixed message: the raw output never leaves this function. */
export function describeFailure(stderr: string): string {
  const text = stderr.toLowerCase();
  if (
    /gh auth login|not logged in|bad credentials|http 401|authentication (?:failed|required)|requires authentication|invalid token|token .*(?:expired|invalid)|no oauth token/.test(
      text,
    )
  ) {
    return 'GitHub CLI is not authenticated. The operator must sign in with "gh auth login".';
  }
  if (/rate limit|http 429|secondary|abuse detection/.test(text)) {
    return 'GitHub rate limit reached. Try again later.';
  }
  if (
    /dial tcp|no such host|could not resolve host|connection (?:refused|reset)|tls|network|timeout|timed out|i\/o/.test(
      text,
    )
  ) {
    return 'Could not reach GitHub (network error). Try again later.';
  }
  if (
    /http 403|http 404|resource not accessible|could not resolve to a repository|permission|not found|forbidden/.test(
      text,
    )
  ) {
    return 'GitHub refused the request: the account has no permission on the repository, or the repository was not found.';
  }
  return 'GitHub request failed.';
}

function describeError(error: unknown): GithubIssueError {
  if (error instanceof GithubIssueError) return error;
  if (error instanceof GhNotInstalledError) {
    return new GithubIssueError(
      'GitHub CLI is not installed on the server. The operator must install it and run "gh auth login".',
    );
  }
  if (error instanceof GhTimeoutError) {
    return new GithubIssueError(
      error.reason === 'timeout'
        ? 'GitHub did not answer in time. Try again later.'
        : 'GitHub call aborted: run time limit reached.',
    );
  }
  return new GithubIssueError('GitHub request failed.');
}

const issueListSchema = z.array(
  z.object({ number: z.number().int(), title: z.string(), url: z.string() }),
);
const labelListSchema = z.array(z.object({ name: z.string() }));

function parseJson<T>(text: string, schema: z.ZodType<T>): T {
  try {
    const parsed = schema.safeParse(JSON.parse(text));
    if (parsed.success) return parsed.data;
  } catch {
    // falls through to the fixed message
  }
  throw new GithubIssueError('GitHub returned an unexpected response.');
}

/** The agent name as it goes into a public issue: plain characters only (no mentions, links or HTML). */
function plainName(name: string | undefined): string {
  const plain = (name ?? '')
    .replace(/[^A-Za-z0-9 _.-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return plain || 'unnamed agent';
}

function issueBody(
  body: string | undefined,
  agentName: string | undefined,
  agentId: string,
): string {
  const footer = `Created by agent "${plainName(agentName)}" (${agentId}) with the Almanac github.create_issue tool.`;
  return body?.trim() ? `${body.trim()}\n\n---\n${footer}\n` : `${footer}\n`;
}

/** Reads the issue URL printed by `gh issue create` and checks it points at the configured repository. */
function parseIssueUrl(stdout: string, repo: string): GithubIssueRef['url'] {
  const match =
    /https:\/\/github\.com\/([^/\s]+)\/([^/\s]+)\/issues\/(\d+)/.exec(stdout);
  if (
    !match ||
    `${match[1]}/${match[2]}`.toLowerCase() !== repo.toLowerCase()
  ) {
    throw new GithubIssueError('GitHub returned an unexpected response.');
  }
  return match[0];
}

/**
 * `github.create_issue`: opens an issue in the one repository the operator
 * configured, with the GitHub CLI of the server. The repository, the limits and
 * the on/off switch come from the environment only; the agent supplies a title,
 * a body and labels. Every failure is a `GithubIssueError` with a fixed message.
 */
export async function githubCreateIssue(
  rawInput: unknown,
  context?: ToolContext,
  config: GithubIssueConfig = readGithubIssueConfig(),
  deps: GithubIssueDeps = defaultDeps,
): Promise<GithubCreateIssueResult> {
  // 1. Validation, before anything else and without calling GitHub (CA2, CA3).
  const parsed = githubCreateIssueInputSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new GithubIssueError(
      `Invalid arguments: ${parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'input'} ${issue.message}`)
        .join('; ')}`,
    );
  }
  const input = parsed.data;

  // 2. Only inside a run that carries its own quota: without it the per-run
  // limit could not be enforced, so the tool refuses (CA6).
  const quota = context?.issueQuota;
  if (!context || !quota) {
    throw new GithubIssueError(
      'github.create_issue can only run inside an agent run.',
    );
  }

  // 3. The operator's switch and settings (CA10).
  if (!config.enabled) {
    throw new GithubIssueError(
      'github.create_issue is not enabled on this server. The operator must set GITHUB_ISSUES_ENABLED=true.',
    );
  }
  const repo = config.repo;
  if (!repo) {
    throw new GithubIssueError(
      'github.create_issue is not configured correctly: GITHUB_ISSUES_REPO must look like "owner/name".',
    );
  }

  // 4. Nothing model-written goes to a shared place with a credential in it.
  if (
    detectCredentials(
      [input.title, input.body ?? '', ...(input.labels ?? [])].join('\n'),
    )
  ) {
    throw new GithubIssueError(
      'The issue was not created: the text looks like it contains a credential. Remove it and try again.',
    );
  }

  // 5. Limit per run (CA6).
  if (quota.created >= config.maxPerRun) {
    throw new GithubIssueError(
      `Issue limit per run reached (${config.maxPerRun}): no more issues can be created in this run.`,
    );
  }

  // 6. The same title already created in this run is a duplicate whatever GitHub's index says (CA5).
  const titleKey = normalizeTitle(input.title);
  const createdHere = quota.titles.get(titleKey);
  if (createdHere) {
    return {
      created: false,
      reason: 'An issue with this title was already created in this run.',
      ...createdHere,
    };
  }

  // One time budget for the whole tool call, bounded by the run's own deadline.
  const deadline = Date.now() + config.timeoutMs;
  const gh = async (
    args: string[],
    stdin?: string,
    tolerate?: RegExp,
  ): Promise<GhResult> => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new GhTimeoutError('timeout');
    let result: GhResult;
    try {
      result = await deps.run(args, {
        timeoutMs: remaining,
        ...(stdin !== undefined ? { input: stdin } : {}),
        ...(context.signal ? { signal: context.signal } : {}),
      });
    } catch (error) {
      throw describeError(error);
    }
    if (result.exitCode !== 0) {
      // A failure the caller expects (the label already exists) is not an error.
      if (tolerate?.test(result.stderr)) return result;
      throw new GithubIssueError(describeFailure(result.stderr));
    }
    return result;
  };

  try {
    // 7. An open issue with the same title (trimmed, case-insensitive) is returned, not duplicated (CA5).
    const open = parseJson(
      (
        await gh([
          'issue',
          'list',
          '--repo',
          repo,
          '--state',
          'open',
          '--limit',
          '1000',
          '--json',
          'number,title,url',
        ])
      ).stdout,
      issueListSchema,
    );
    const existing = open.find(
      (issue) => normalizeTitle(issue.title) === titleKey,
    );
    if (existing) {
      return {
        created: false,
        reason: 'An open issue with this title already exists.',
        number: existing.number,
        url: existing.url,
        title: existing.title,
      };
    }

    // 8. The labels the agent asked for must exist; the origin label is created when missing (CA8, CA9).
    const known = new Set(
      parseJson(
        (
          await gh([
            'label',
            'list',
            '--repo',
            repo,
            '--limit',
            '1000',
            '--json',
            'name',
          ])
        ).stdout,
        labelListSchema,
      ).map((label) => label.name.toLowerCase()),
    );
    const requested = (input.labels ?? []).filter(
      (label, index, all) =>
        all.findIndex(
          (other) => other.toLowerCase() === label.toLowerCase(),
        ) === index,
    );
    const originKey = config.originLabel.toLowerCase();
    const missing = requested.filter(
      (label) =>
        label.toLowerCase() !== originKey && !known.has(label.toLowerCase()),
    );
    if (!known.has(originKey)) {
      await gh(
        [
          'label',
          'create',
          config.originLabel,
          '--repo',
          repo,
          '--description',
          ORIGIN_LABEL_DESCRIPTION,
          '--color',
          ORIGIN_LABEL_COLOR,
        ],
        undefined,
        /already exists/i,
      );
    }

    // 9. Create (CA1, CA4, CA9). Title and label are elements of the argument
    // vector and the body goes through stdin: no shell, nothing interpreted.
    // A label that does not exist is left out, never invented in the repository;
    // the result tells the agent which ones were ignored.
    const labels = [
      ...requested.filter(
        (label) =>
          label.toLowerCase() !== originKey && !missing.includes(label),
      ),
      config.originLabel,
    ];
    const created = await gh(
      [
        'issue',
        'create',
        '--repo',
        repo,
        '--title',
        input.title,
        '--body-file',
        '-',
        ...labels.flatMap((label) => ['--label', label]),
      ],
      issueBody(input.body, context.agentName, context.agentId),
    );
    const url = parseIssueUrl(created.stdout, repo);
    const number = Number(url.slice(url.lastIndexOf('/') + 1));
    const ref: GithubIssueRef = { number, url, title: input.title };

    quota.created += 1;
    quota.titles.set(titleKey, ref);
    deps.log(
      `github.create_issue: agent ${context.agentId} created issue #${number}`,
    );
    return {
      created: true,
      ...ref,
      ...(missing.length > 0 ? { ignoredLabels: missing } : {}),
    };
  } catch (error) {
    throw describeError(error);
  }
}
