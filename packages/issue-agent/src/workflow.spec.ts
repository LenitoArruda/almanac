import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Git may check the file out with CRLF on Windows; the assertions below assume LF.
const workflow = readFileSync(
  fileURLToPath(
    new URL("../../../.github/workflows/issue-agent.yml", import.meta.url),
  ),
  "utf8",
).replace(/\r\n/g, "\n");

/** The workflow without comment lines (comments may mention commands on purpose). */
const code = workflow
  .split("\n")
  .filter((line) => !line.trim().startsWith("#"))
  .join("\n");

/** Splits the `jobs:` section into one text per job (two-space indented keys). */
function jobs(): Record<string, string> {
  const section = workflow.slice(workflow.indexOf("\njobs:\n") + 6);
  const parts = section.split(/^ {2}([a-z][\w-]*):\n/m);
  const result: Record<string, string> = {};
  for (let i = 1; i < parts.length; i += 2)
    result[parts[i] as string] = parts[i + 1] as string;
  return result;
}

/** Guards of the security model of the workflow (spec 021 CA2, CA8-CA11): the text must not drift. */
describe("issue-agent workflow", () => {
  const all = jobs();

  it("declares the three jobs", () => {
    expect(Object.keys(all)).toEqual(["gate", "propose", "respond"]);
  });

  it("triggers on opened issues, plus manual reruns, from the default branch workflow", () => {
    expect(workflow).toMatch(/issues:\n\s+types: \[opened\]/);
    expect(workflow).toContain("workflow_dispatch:");
    expect(workflow).toContain("issue_number:");
    expect(workflow).not.toMatch(/^\s+(pull_request|pull_request_target):/m);
    // Manual runs only from the default branch, as the workflow file comes from the ref.
    expect(all["gate"]).toContain(
      "github.ref_name == github.event.repository.default_branch",
    );
  });

  it("starts with no permissions and gives each job only what it needs", () => {
    expect(workflow).toMatch(/^permissions: \{\}$/m);
    expect(all["gate"]).toMatch(
      /permissions:\n\s+contents: read\n\s+issues: read\n\s+pull-requests: read\n/,
    );
    expect(all["propose"]).toMatch(/permissions:\n\s+contents: read\n/);
    expect(all["respond"]).toMatch(/permissions:\n\s+contents: read\n/);
    // Only the GitHub App token (inputs named `permission-*`) may carry write access.
    for (const job of Object.values(all))
      for (const match of job.matchAll(/^\s*([\w-]+): write$/gm))
        expect(match[1]).toMatch(/^permission-/);
  });

  it("gives the OpenAI key to the model step only, in a job with no GitHub token (CA10)", () => {
    expect(workflow.match(/secrets\.OPENAI_API_KEY/g)).toHaveLength(1);
    expect(all["propose"]).toContain("secrets.OPENAI_API_KEY");
    expect(all["gate"]).not.toContain("OPENAI");
    expect(all["respond"]).not.toContain("OPENAI");
    expect(all["propose"]).not.toContain("github.token");
    expect(all["propose"]).not.toContain("ISSUE_AGENT_APP");
    expect(all["propose"]).not.toMatch(/secrets\.(?!OPENAI_API_KEY)/);
  });

  it("opens the PR with a GitHub App token scoped to this repository (CA8)", () => {
    const respond = all["respond"] as string;
    expect(respond).toContain("actions/create-github-app-token@v2");
    expect(respond).toContain("secrets.ISSUE_AGENT_APP_ID");
    expect(respond).toContain("secrets.ISSUE_AGENT_APP_PRIVATE_KEY");
    expect(respond).toContain(
      "repositories: ${{ github.event.repository.name }}",
    );
    expect(respond).toContain("permission-contents: write");
    expect(respond).toContain("permission-pull-requests: write");
    expect(respond).toContain("permission-issues: write");
    expect(respond).toContain("AGENT_TOKEN: ${{ steps.app.outputs.token }}");
    // The default token never writes: it could not trigger 022/023.
    expect(respond).not.toContain("github.token");
    expect(workflow.match(/ISSUE_AGENT_APP_ID/g)).toHaveLength(1);
  });

  it("never installs dependencies or runs repository scripts (no hooks, nothing generated runs)", () => {
    expect(code).not.toMatch(
      /bun (install|run|add|x)\b|npm (install|ci|run)\b/,
    );
    expect(code).not.toMatch(/\bgit (commit|push|checkout)\b/);
    expect(all["propose"]).toMatch(
      /pip install --no-cache-dir "openai==\$\{OPENAI_CLI_VERSION\}"/,
    );
  });

  it("pins the OpenAI CLI, the only version that still ships the `openai` command", () => {
    expect(workflow).toContain('OPENAI_CLI_VERSION: "2.30.0"');
    expect(workflow).toContain('PYTHON_VERSION: "3.12"');
    expect(all["propose"]).toContain("openai --version");
  });

  it("never interpolates issue-controlled text into a script (CA9)", () => {
    expect(workflow).not.toMatch(
      /\$\{\{\s*github\.event\.issue\.(title|body|user|labels)/,
    );
    expect(workflow).not.toMatch(/\$\{\{\s*github\.event\.comment/);
    // The only value taken from the event is the numeric issue number, used in `env:` and `group:`.
    const interpolated = [
      ...workflow.matchAll(/\$\{\{\s*github\.event\.issue\.([a-z_]+)/g),
    ];
    expect(interpolated.every((m) => m[1] === "number")).toBe(true);
    for (const run of workflow.matchAll(/^\s+run: (.*)$/gm))
      expect(run[1]).not.toContain("${{");
  });

  it("persists no checkout credentials", () => {
    const checkouts = workflow.match(/actions\/checkout@v4/g)?.length ?? 0;
    const safe = workflow.match(/persist-credentials: false/g)?.length ?? 0;
    expect(checkouts).toBe(3);
    expect(safe).toBe(checkouts);
  });

  it("fits the 10 minute budget of the spec", () => {
    const timeouts = [
      ...workflow.matchAll(/^ {4}timeout-minutes: (\d+)$/gm),
    ].map((m) => Number(m[1]));
    expect(timeouts).toHaveLength(3);
    expect(
      timeouts.reduce((sum, minutes) => sum + minutes, 0),
    ).toBeLessThanOrEqual(10);
  });

  it("serializes runs per issue without cancelling a run in progress (CA7)", () => {
    expect(workflow).toMatch(/concurrency:\n\s+group: issue-agent-/);
    expect(workflow).toContain("cancel-in-progress: false");
  });

  it("reports a failed model step through the respond job (CA11)", () => {
    const respond = all["respond"] as string;
    expect(respond).toContain("if: always() && needs.gate.result == 'success'");
    expect(respond).toContain("PROPOSE_RESULT: ${{ needs.propose.result }}");
    expect(all["propose"]).toMatch(
      /if: always\(\)\n\s+with:\n\s+name: issue-agent-proposal/,
    );
  });

  it("does not touch the other workflows", () => {
    expect(code).not.toContain("pr-qa");
    expect(code).not.toMatch(/gh pr merge|--auto|automerge/i);
  });
});
