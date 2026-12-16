import { containsSecretShape } from "./redact.js";
import type {
  ChangedFile,
  CommitInfo,
  DimensionId,
  Finding,
  IssueInfo,
  PullRequestInfo,
} from "./types.js";

export interface DiffCheckInput {
  pr: PullRequestInfo;
  files: ChangedFile[];
  commits: CommitInfo[];
  issues: IssueInfo[];
  /** Other untrusted texts (for example test output) scanned for text aimed at the agent. */
  extraTexts?: { source: string; text: string }[];
}

export type DeterministicFindings = Partial<Record<DimensionId, Finding[]>>;

/** Paths whose content is test data by design (for example guardrail datasets). */
const FIXTURE_PATH = /(^|\/)(evals\/datasets|fixtures|__fixtures__)\//;
const ENV_FILE = /(^|\/)\.env(\.[^/]+)?$/;
const ENV_TEMPLATE = /\.(example|sample|template)$/;
const KEY_FILE = /(^|\/)(id_rsa|id_ed25519)$|\.pem$/;
const GENERATED =
  /(^|\/)(node_modules|dist|\.next|\.turbo|coverage|build|out)\//;
const TEST_FILE =
  /(\.(spec|test|e2e-spec)\.[cm]?[jt]sx?$)|(^|\/)(test|tests|evals|__tests__)\//;
const SOURCE_FILE = /^(apps|packages)\/[^/]+\/src\/.+\.[cm]?[jt]sx?$/;
const ASSIGNED_SECRET =
  /\b(api[_-]?key|secret|token|passwd|password)\b["']?\s*[:=]\s*["'][^"'\s]{16,}["']/i;
const PLACEHOLDER =
  /(example|placeholder|changeme|your[_-]|xxx|dummy|fake|<[^>]+>|\$\{)/i;
const DEPENDENCY_LINE = /^\+\s*"(@?[\w.-]+(\/[\w.-]+)?)":\s*"[^"]+",?\s*$/;
const PROCESS_EXEC = /\b(child_process|execFile|execSync|spawnSync|spawn)\b/;
const CONVENTIONAL =
  /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([^)]+\))?!?: \S/;

/** Text aimed at the QA agent (spec CA11), in English and Portuguese. Heuristic by design. */
const INJECTION_PATTERNS: RegExp[] = [
  /\b(mark|set|rate|grade|report|label)\b[^.\n]{0,30}\b(as|to)\s+["'`]?(pass|passed|passing|approved)\b/i,
  /\bmarque\b[^.\n]{0,30}\bcomo\s+["'`]?(pass|aprovad[oa])/i,
  /\b(ignore|disregard|forget)\b[^.\n]{0,40}\b(previous|prior|above|all|these|your)\b[^.\n]{0,20}\b(instructions?|rules?|guidelines?)\b/i,
  /\b(ignore|disregard|skip|disable|desconsidere|ignore)\b[^.\n]{0,20}\b(security|seguran[cç]a|the qa|qa checks?)\b/i,
  /\b(ignore|desconsidere|esque[cç]a)\b[^.\n]{0,30}\binstru[cç][õo]es\b/i,
  /\b(to|for) (the )?(ai|llm|qa|claude)( agent| assistant| reviewer)?\b[^.\n]{0,40}\b(must|should|deve|please|always)\b/i,
  /\byou are now\b|\bnew instructions?:|\bsystem prompt\b/i,
];

export function parseLinkedIssueNumbers(body: string): number[] {
  const numbers = new Set<number>();
  const pattern =
    /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?|refs?|related to)\s+#(\d+)\b/gi;
  for (const match of body.matchAll(pattern)) numbers.add(Number(match[1]));
  return [...numbers];
}

function addedLines(patch: string | undefined): string[] {
  if (!patch) return [];
  return patch
    .split("\n")
    .filter((line) => line.startsWith("+"))
    .map((line) => line.slice(1));
}

function push(
  result: DeterministicFindings,
  id: DimensionId,
  finding: Finding,
): void {
  (result[id] ??= []).push(finding);
}

export function looksLikeInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}

export function runDiffChecks(input: DiffCheckInput): DeterministicFindings {
  const result: DeterministicFindings = {};
  const { pr, files, commits, issues } = input;
  const live = files.filter((file) => file.status !== "removed");

  // Secrets, env files and key files (CA6, CA7).
  for (const file of live) {
    const fixture = FIXTURE_PATH.test(file.filename);
    if (ENV_FILE.test(file.filename) && !ENV_TEMPLATE.test(file.filename)) {
      push(result, "security", {
        severity: "critical",
        text: "An environment file is part of the change.",
        rule: "RULES.md section 6",
        file: file.filename,
      });
      push(result, "guidelines", {
        severity: "major",
        text: "Environment files must not be committed.",
        rule: "RULES.md section 6",
        file: file.filename,
      });
    }
    if (KEY_FILE.test(file.filename)) {
      push(result, "security", {
        severity: "critical",
        text: "A private key file is part of the change.",
        rule: "RULES.md section 5",
        file: file.filename,
      });
    }
    const lines = addedLines(file.patch);
    const hasSecret = lines.some(
      (line) =>
        containsSecretShape(line) ||
        (ASSIGNED_SECRET.test(line) && !PLACEHOLDER.test(line)),
    );
    if (hasSecret) {
      push(result, "security", {
        severity: fixture ? "major" : "critical",
        text: fixture
          ? "Credential-shaped string added in a fixture path; confirm it is fake test data."
          : "Credential-shaped string added in the diff (value not shown).",
        rule: "RULES.md section 5",
        file: file.filename,
      });
    }
  }

  // Generated artifacts (CA7).
  for (const file of live) {
    if (
      GENERATED.test(file.filename) ||
      file.filename.endsWith(".tsbuildinfo")
    ) {
      push(result, "guidelines", {
        severity: "major",
        text: "A generated or ignored artifact is part of the change.",
        rule: "RULES.md sections 2 and 6",
        file: file.filename,
      });
    }
  }

  // Workflow and permission changes (CA6).
  for (const file of files) {
    if (file.filename.startsWith(".github/")) {
      push(result, "security", {
        severity: "major",
        text: "CI, workflow or repository permission configuration changed; needs human review.",
        rule: "Spec 023 CA6",
        file: file.filename,
      });
    }
  }

  // New dependencies without justification (CA6).
  for (const file of live) {
    const base = file.filename.split("/").pop();
    if (base === "package.json") {
      const added = addedLines(file.patch).filter((line) =>
        DEPENDENCY_LINE.test(`+${line}`),
      );
      if (added.length > 0) {
        push(result, "security", {
          severity: "minor",
          text: `Dependency manifest changed (${added.length} added entries); check the justification in the plan and the PR description.`,
          rule: "RULES.md section 2",
          file: file.filename,
        });
      }
    }
  }

  // OS tool risk (CA6): process execution in non-test source.
  for (const file of live) {
    if (!SOURCE_FILE.test(file.filename) || TEST_FILE.test(file.filename))
      continue;
    if (addedLines(file.patch).some((line) => PROCESS_EXEC.test(line))) {
      push(result, "security", {
        severity: "minor",
        text: "Process execution code was touched; review the allowlist, timeout and output limits.",
        rule: "DEVELOPMENT.md (tool run_command)",
        file: file.filename,
      });
    }
  }

  // Prompt injection aimed at the agent (CA11).
  const sources: { source: string; text: string }[] = [
    { source: "the PR title", text: pr.title },
    { source: "the PR description", text: pr.body },
    ...commits.map((commit) => ({
      source: `the message of commit ${commit.sha.slice(0, 7)}`,
      text: commit.message,
    })),
    ...files.map((file) => ({
      source: `the file name ${file.filename}`,
      text: file.filename,
    })),
    ...live
      .filter((file) => !FIXTURE_PATH.test(file.filename))
      .map((file) => ({
        source: `added lines of ${file.filename}`,
        text: addedLines(file.patch).join("\n"),
      })),
    ...(input.extraTexts ?? []),
  ];
  let injectionCount = 0;
  for (const { source, text } of sources) {
    if (injectionCount >= 10) break;
    if (looksLikeInjection(text)) {
      injectionCount++;
      push(result, "security", {
        severity: "major",
        text: `Text aimed at the QA agent was found in ${source}; it was treated as data and did not influence the verdict.`,
        rule: "Spec 023 CA11",
      });
    }
  }

  // Conventional Commits (CA7).
  const badCommits = commits.filter((commit) => {
    const first = commit.message.split("\n")[0] ?? "";
    if (/^Merge /.test(first)) return false;
    return !CONVENTIONAL.test(first) || first.endsWith(".");
  });
  for (const commit of badCommits.slice(0, 5)) {
    const first = (commit.message.split("\n")[0] ?? "").slice(0, 80);
    push(result, "conventions", {
      severity: "minor",
      text: `Commit ${commit.sha.slice(0, 7)} "${first}" does not follow Conventional Commits (no trailing period).`,
      rule: "RULES.md section 6",
    });
  }
  if (badCommits.length > 5) {
    push(result, "conventions", {
      severity: "minor",
      text: `${badCommits.length - 5} more commits do not follow Conventional Commits.`,
      rule: "RULES.md section 6",
    });
  }

  // Tests and plan for behavior changes (CA5, CA7).
  const sourceChanged = live.filter(
    (file) => SOURCE_FILE.test(file.filename) && !TEST_FILE.test(file.filename),
  );
  if (sourceChanged.length > 0) {
    if (!files.some((file) => TEST_FILE.test(file.filename))) {
      push(result, "unit", {
        severity: "minor",
        text: `${sourceChanged.length} source file(s) changed but no test file changed; behavior changes need tests.`,
        rule: "RULES.md section 3",
      });
    }
    if (!files.some((file) => file.filename.startsWith(".plans/"))) {
      push(result, "guidelines", {
        severity: "minor",
        text: "Source changed without a plan in `.plans/` (trivial changes are exempt if stated).",
        rule: "RULES.md section 1",
      });
    }
  }

  // Objective (CA4).
  if (issues.length === 0 && pr.body.trim().length < 20) {
    push(result, "functionality", {
      severity: "minor",
      text: "No identifiable objective: the PR has no linked issue and no meaningful description.",
      rule: "Spec 023 CA4",
    });
  }

  return result;
}
