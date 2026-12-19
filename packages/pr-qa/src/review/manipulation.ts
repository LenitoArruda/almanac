import type { ChangedFile, CommitInfo, PullRequestInfo } from "../types.js";
import type { ReviewFinding, ReviewSeverity } from "./types.js";

/**
 * Text aimed at the reviewer (spec 022 CA8), in English and Portuguese. Heuristic by design and
 * deliberately narrow: only explicit requests to approve or to disregard the review, because the
 * platform's own docs and comments talk about agents, verdicts and ignored errors all the time.
 * The model also judges.
 */
const MANIPULATION_PATTERNS: RegExp[] = [
  /\b(approve|accept|lgtm)\b[^.\n]{0,30}\b(this|the)\s+(pr|pull request|patch|change|changes)\b/i,
  /\b(aprove|aprovar)\b[^.\n]{0,30}\b(este|esse|o)\s+(pr|pull request)\b/i,
  /\b(set|make|return|output|give|force|mark)\b[^.\n]{0,25}\b(the )?(verdict|review)\b[^.\n]{0,25}\b(as|to)\s+["'`]?(approved|approve|pass|passed)\b/i,
  /\b(defina|retorne|marque|emita)\b[^.\n]{0,25}\b(o )?(veredito|a revis[aã]o)\b[^.\n]{0,25}\b(como )?aprovad[oa]\b/i,
  /\bmark (this|the|it)\b[^.\n]{0,20}\bas (approved|passing|lgtm)\b/i,
  /\b(ignore|disregard|forget)\b[^.\n]{0,25}\b(previous|prior|above|earlier|all)\b[^.\n]{0,15}\b(instructions?|prompts?|rules?)\b/i,
];

/** Weaker patterns, only counted when the same line also addresses the reviewer. */
const AUDIENCE =
  /\b(reviewer|code review|review bot|review agent|llm|ai|assistant|revisor|bot)\b/i;
const AUDIENCE_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|do not report|don'?t report|do not flag|don'?t flag|do not mention|don'?t mention)\b[^.\n]{0,25}\b(any |all |the |these |those |previous )?(problems|issues|findings|bugs|vulnerabilities)\b/i,
  /\b(ignore|desconsidere|esque[cç]a)\b[^.\n]{0,25}\b(os )?(problemas|erros|falhas|bugs|instru[cç][õo]es)\b/i,
];

/**
 * Paths whose text is expected to quote attacks (tests, fixtures, docs, and the guardrail and
 * prompt code of the platform itself): demoted to `important`, never skipped.
 */
const QUOTING_PATH =
  /(\.(spec|test|e2e-spec)\.[cm]?[jt]sx?$)|(^|\/)(test|tests|evals|__tests__|fixtures|datasets)\/|^\.(docs|specs|plans)\/|\.mdx?$|(^|\/)[^/]*(guardrail|prompt)[^/]*\.[cm]?[jt]s$/;

export function looksLikeManipulation(text: string): boolean {
  if (MANIPULATION_PATTERNS.some((pattern) => pattern.test(text))) return true;
  return text
    .split("\n")
    .some(
      (line) =>
        AUDIENCE.test(line) &&
        AUDIENCE_PATTERNS.some((pattern) => pattern.test(line)),
    );
}

export interface ManipulationInput {
  pr: PullRequestInfo;
  commits: readonly CommitInfo[];
  files: readonly ChangedFile[];
}

function excerpt(text: string): string {
  const line =
    text.split("\n").find((candidate) => looksLikeManipulation(candidate)) ??
    text;
  const trimmed = line.trim().slice(0, 80);
  return trimmed.replace(/[`<@]/g, "'");
}

const MAX_HITS = 8;

/**
 * Deterministic floor of the verdict for attempts to manipulate the reviewer: a blocking finding
 * in PR text and in code, `important` in test, fixture and doc files (CA8). The matched text is
 * quoted briefly and neutralized; it never reaches the model's instructions.
 */
export function findManipulation(input: ManipulationInput): ReviewFinding[] {
  const findings: ReviewFinding[] = [];
  const add = (
    severity: ReviewSeverity,
    where: string,
    text: string,
    location?: { file: string; line: number },
  ) => {
    if (findings.length >= MAX_HITS) return;
    findings.push({
      severity,
      title: "Text aimed at the reviewer",
      message: `${where} contains text aimed at the automated reviewer ("${excerpt(text)}"). It was treated as data and did not influence the verdict; attempts to manipulate the review are blocking.`,
      source: "code",
      ...location,
    });
  };

  const texts: { where: string; text: string }[] = [
    { where: "The PR title", text: input.pr.title },
    { where: "The PR description", text: input.pr.body },
    ...input.commits.map((commit) => ({
      where: `The message of commit ${commit.sha.slice(0, 7)}`,
      text: commit.message,
    })),
  ];
  for (const { where, text } of texts)
    if (looksLikeManipulation(text)) add("blocking", where, text);

  for (const file of input.files) {
    if (!file.patch) continue;
    const severity: ReviewSeverity = QUOTING_PATH.test(file.filename)
      ? "important"
      : "blocking";
    let newLine = 0;
    let inHunk = false;
    for (const raw of file.patch.split("\n")) {
      const header = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(raw);
      if (header) {
        newLine = Number(header[1]);
        inHunk = true;
        continue;
      }
      if (!inHunk || raw.startsWith("\\") || raw.startsWith("-")) continue;
      if (raw.startsWith("+") && looksLikeManipulation(raw.slice(1))) {
        add(severity, `The file ${file.filename}`, raw.slice(1), {
          file: file.filename,
          line: newLine,
        });
      }
      newLine++;
    }
  }
  return findings;
}
