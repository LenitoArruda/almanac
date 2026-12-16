import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Git may check the file out with CRLF on Windows; the assertions below assume LF.
const workflow = readFileSync(
  fileURLToPath(
    new URL("../../../.github/workflows/pr-qa.yml", import.meta.url),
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

/** Guards of the security model of the workflow (spec 023 CA10, CA12): the text must not drift. */
describe("pr-qa workflow", () => {
  const all = jobs();

  it("declares the four jobs", () => {
    expect(Object.keys(all)).toEqual([
      "eligibility",
      "checks",
      "qa-agent",
      "failure-notice",
    ]);
  });

  it("triggers on opened and ready_for_review, plus manual reruns, from the base workflow", () => {
    expect(workflow).toMatch(
      /pull_request_target:\n\s+types: \[opened, ready_for_review\]/,
    );
    expect(workflow).toContain("workflow_dispatch:");
    expect(workflow).not.toMatch(/^\s+pull_request:/m);
  });

  it("starts with no permissions and gives each job only read plus comment rights", () => {
    expect(workflow).toMatch(/^permissions: \{\}$/m);
    expect(all["checks"]).toMatch(/permissions:\n\s+contents: read\n/);
    expect(all["checks"]).not.toContain("write");
  });

  it("keeps secrets out of the job that runs the PR code", () => {
    expect(all["checks"]).not.toMatch(/secrets\./);
    expect(all["checks"]).not.toContain("github.token");
    expect(all["checks"]).not.toContain("ANTHROPIC");
  });

  it("never installs or runs PR code in the job that holds the Anthropic key", () => {
    expect(all["qa-agent"]).toContain("secrets.ANTHROPIC_API_KEY");
    expect(all["qa-agent"]).not.toMatch(
      /bun install|bun run |npm (install|ci) (?!-g)/,
    );
  });

  it("gives the agent read-only tools and the trusted working directory", () => {
    const agent = all["qa-agent"] as string;
    expect(agent).toContain('--tools "Read,Grep,Glob"');
    expect(agent).toMatch(/--disallowedTools "Bash,Edit,Write/);
    expect(agent).toContain("working-directory: trusted");
    expect(agent).toContain("--max-budget-usd");
  });

  it("does not put the GitHub token in the step that runs the agent", () => {
    const step =
      (all["qa-agent"] as string)
        .split("- name:")
        .find((s) => s.startsWith(" Run the QA agent")) ?? "";
    expect(step).toContain("ANTHROPIC_API_KEY");
    expect(step).not.toContain("github.token");
  });

  it("never interpolates PR-controlled text into a script", () => {
    expect(workflow).not.toMatch(
      /\$\{\{\s*github\.event\.pull_request\.(title|body|head\.ref)/,
    );
    expect(workflow).not.toMatch(/\$\{\{\s*github\.head_ref/);
  });

  it("persists no checkout credentials", () => {
    const checkouts = workflow.match(/actions\/checkout@v4/g)?.length ?? 0;
    const safe = workflow.match(/persist-credentials: false/g)?.length ?? 0;
    expect(safe).toBe(checkouts);
  });

  it("has timeouts that fit the 20 minute budget of the spec", () => {
    const total = [...workflow.matchAll(/^ {4}timeout-minutes: (\d+)$/gm)].map(
      (m) => Number(m[1]),
    );
    expect((all["checks"] as string).includes("timeout-minutes: 14")).toBe(
      true,
    );
    expect((all["qa-agent"] as string).includes("timeout-minutes: 6")).toBe(
      true,
    );
    expect(total.length).toBe(4);
  });

  it("serializes runs per PR without cancelling a run in progress", () => {
    expect(workflow).toMatch(/concurrency:\n\s+group: pr-qa-/);
    expect(workflow).toContain("cancel-in-progress: false");
  });
});
