import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Git may check the file out with CRLF on Windows; the assertions below assume LF.
const workflow = readFileSync(
  fileURLToPath(
    new URL("../../../../.github/workflows/pr-review.yml", import.meta.url),
  ),
  "utf8",
).replace(/\r\n/g, "\n");

/** Splits the `jobs:` section into one text per job (two-space indented keys). */
function jobs(): Record<string, string> {
  const section = workflow.slice(workflow.indexOf("\njobs:\n") + 6);
  const parts = section.split(/^ {2}([a-z][\w-]*):\n/m);
  const result: Record<string, string> = {};
  for (let i = 1; i < parts.length; i += 2)
    result[parts[i] as string] = parts[i + 1] as string;
  return result;
}

/** Text of one step of a job, from its `- name:`/`- id:`/`- run:` line to the next step. */
function step(job: string, needle: string): string {
  return (
    job.split(/^ {6}- /m).find((candidate) => candidate.includes(needle)) ?? ""
  );
}

/** Guards of the security model of the review workflow (spec 022 CA2, CA8-CA11): no drift. */
describe("pr-review workflow", () => {
  const all = jobs();

  it("declares the four jobs", () => {
    expect(Object.keys(all)).toEqual([
      "prepare",
      "review",
      "publish",
      "failure-notice",
    ]);
  });

  it("triggers only on opened and ready_for_review, from the base workflow", () => {
    expect(workflow).toMatch(
      /pull_request_target:\n\s+types: \[opened, ready_for_review\]/,
    );
    expect(workflow).not.toMatch(/^\s+pull_request:/m);
    expect(workflow).not.toContain("workflow_dispatch");
    expect(workflow).not.toContain("synchronize");
  });

  it("skips forks and drafts before any runner starts (CA2)", () => {
    const prepare = all["prepare"] as string;
    expect(prepare).toContain(
      "github.event.pull_request.head.repo.full_name == github.repository",
    );
    expect(prepare).toContain("!github.event.pull_request.draft");
  });

  it("never checks out, installs or runs the code of the PR (CA10)", () => {
    expect(workflow).not.toMatch(/^\s+ref:/m);
    expect(workflow).not.toMatch(/^\s+repository:/m);
    expect(workflow).not.toMatch(/bun install|bun run |npm (install|ci)|yarn /);
    expect(workflow).not.toContain("head.sha");
    expect(workflow).not.toContain("head.ref");
  });

  it("starts with no permissions and gives each job the least it needs", () => {
    expect(workflow).toMatch(/^permissions: \{\}$/m);
    expect(all["prepare"]).toMatch(
      /permissions:\n\s+contents: read\n\s+pull-requests: read\n/,
    );
    expect(all["review"]).toMatch(/permissions:\n\s+contents: read\n/);
    expect(all["review"]).not.toContain("write");
    expect(all["publish"]).toMatch(
      /permissions:\n\s+contents: read\n\s+pull-requests: write\n/,
    );
    expect(all["prepare"]).not.toContain("write");
  });

  it("keeps the OpenAI key out of every job except the one that calls the model", () => {
    expect(workflow.match(/secrets\.OPENAI_API_KEY/g)).toHaveLength(1);
    expect(all["review"]).toContain("secrets.OPENAI_API_KEY");
    for (const name of ["prepare", "publish", "failure-notice"])
      expect(all[name]).not.toMatch(/secrets\.|OPENAI_API_KEY/);
  });

  it("has no GitHub token in the job that holds the OpenAI key", () => {
    expect(all["review"]).not.toContain("github.token");
    expect(all["review"]).not.toContain("GITHUB_TOKEN");
    const model = step(all["review"] as string, "Ask the model");
    expect(model).toContain("OPENAI_API_KEY");
    expect(model).not.toMatch(/github\.token|GITHUB_TOKEN/);
  });

  it("installs the pinned OpenAI CLI, which no longer ships in the 3.x SDK", () => {
    expect(workflow).toContain('OPENAI_CLI_VERSION: "2.34.0"');
    expect(all["review"]).toContain(
      'pip install "openai==${OPENAI_CLI_VERSION}"',
    );
    expect(workflow).not.toMatch(/pip install[^\n]*openai(?!==)/);
  });

  it("never interpolates PR-controlled text into a script (CA8)", () => {
    expect(workflow).not.toMatch(
      /\$\{\{\s*github\.event\.pull_request\.(title|body|head|user|labels)/,
    );
    expect(workflow).not.toMatch(/\$\{\{\s*github\.head_ref/);
    // The only event data that enters the workflow is the PR number (an integer).
    const used = [
      ...workflow.matchAll(/\$\{\{\s*(github\.event\.[\w.]+)/g),
    ].map((m) => m[1]);
    expect(new Set(used)).toEqual(
      new Set(["github.event.pull_request.number"]),
    );
  });

  it("persists no checkout credentials", () => {
    const checkouts = workflow.match(/actions\/checkout@v4/g)?.length ?? 0;
    const safe = workflow.match(/persist-credentials: false/g)?.length ?? 0;
    expect(checkouts).toBeGreaterThan(0);
    expect(safe).toBe(checkouts);
  });

  it("only the publish and failure-notice jobs can write to the pull request", () => {
    expect(workflow.match(/pull-requests: write/g)).toHaveLength(2);
    expect(all["publish"]).toContain("pull-requests: write");
    expect(all["failure-notice"]).toContain("pull-requests: write");
  });

  it("has timeouts that fit the 15 minute budget of the spec", () => {
    const limits = [...workflow.matchAll(/^ {4}timeout-minutes: (\d+)$/gm)].map(
      (m) => Number(m[1]),
    );
    expect(limits).toHaveLength(4);
    expect(limits.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(15);
    expect(
      step(all["review"] as string, "Ask the model").includes(
        "timeout-minutes: 6",
      ),
    ).toBe(true);
  });

  it("serializes runs per PR without cancelling a run in progress (CA9)", () => {
    expect(workflow).toMatch(/concurrency:\n\s+group: pr-review-/);
    expect(workflow).toContain("cancel-in-progress: false");
  });

  it("posts the failure notice when an eligible run did not finish, never a verdict (CA11)", () => {
    const notice = all["failure-notice"] as string;
    expect(notice).toContain("always()");
    expect(notice).toContain("needs.prepare.outputs.eligible == 'true'");
    expect(notice).toContain("needs.review.result != 'success'");
    expect(notice).toContain("needs.publish.result != 'success'");
    expect(notice).toContain("fail-notice");
  });

  it("passes data between jobs only as short-lived artifacts", () => {
    expect(workflow.match(/retention-days: 1/g)).toHaveLength(2);
    expect(all["publish"]).toContain("name: pr-review-context");
    expect(all["publish"]).toContain("name: pr-review-output");
  });
});
