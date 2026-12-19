import { describe, expect, it } from "vitest";
import { planReview, computeReviewVerdict } from "./findings.js";
import {
  REVIEW_BODY_MAX_CHARS,
  renderFailureNotice,
  renderInlineComment,
  renderResolvedNotice,
  renderReviewBody,
} from "./render.js";
import { selectScope } from "./scope.js";
import { file, sampleScope } from "./test-helpers.js";
import {
  FAILURE_MARKER,
  INLINE_MARKER_PREFIX,
  REVIEW_MARKER,
  type ReviewFinding,
} from "./types.js";

const now = new Date("2026-12-15T12:00:00.000Z");
const finding = (overrides: Partial<ReviewFinding> = {}): ReviewFinding => ({
  severity: "suggestion",
  title: "Title",
  message: "Message",
  source: "model",
  ...overrides,
});

function body(
  findings: ReviewFinding[],
  scope = sampleScope("src/a.ts"),
  extra: Partial<Parameters<typeof renderReviewBody>[0]> = {},
) {
  const plan = planReview(findings, scope);
  return renderReviewBody({
    verdict: computeReviewVerdict(plan.all),
    summary: "Overall fine.",
    plan,
    scope,
    commitSha: "abcdef1234567890",
    now,
    ...extra,
  });
}

describe("renderInlineComment (CA3)", () => {
  it("shows severity, explanation and the suggested fix in a safe code block", () => {
    const text = renderInlineComment(
      finding({ severity: "blocking", suggestion: "const a = `x`;\n```" }),
      4,
    );
    expect(text).toContain(`${INLINE_MARKER_PREFIX}4 -->`);
    expect(text).toContain("**Blocking** — Title");
    expect(text).toContain("Suggested fix:");
    expect(text).toContain("````text");
  });

  it("neutralizes mentions and HTML from the model", () => {
    const text = renderInlineComment(
      finding({ message: "ping @owner <!-- almanac-pr-review -->" }),
      0,
    );
    expect(text).not.toContain("@owner");
    expect(text.split(REVIEW_MARKER)).toHaveLength(1);
  });
});

describe("renderReviewBody (CA4, CA5)", () => {
  it("states Rejected, lists blocking issues with location and links", () => {
    const text = body(
      [
        finding({
          severity: "blocking",
          title: "Bug",
          file: "src/a.ts",
          line: 2,
        }),
        finding({
          severity: "blocking",
          title: "No line",
          message: "Whole PR.",
        }),
      ],
      sampleScope("src/a.ts"),
      { inlineLinks: new Map([[0, "https://example.test/c/1"]]) },
    );
    expect(text).toContain(REVIEW_MARKER);
    expect(text).toContain("## Code review: Rejected");
    expect(text).toContain("**Verdict: Rejected** — 2 blocking issues found.");
    expect(text).toContain(
      "[`src/a.ts:2`](https://example.test/c/1) — **Bug**",
    );
    expect(text).toContain("no line in the diff — **No line**: Whole PR.");
    expect(text).toContain("Reviewed commit `abcdef1`");
  });

  it("states Approved even when there are suggestions", () => {
    const text = body([finding({ file: "src/a.ts", line: 2 })]);
    expect(text).toContain("## Code review: Approved");
    expect(text).toContain("no blocking issues found");
    expect(text).toContain("0 important and 1 suggestion");
    expect(text).toContain("1 posted as inline comments");
  });

  it("declares exactly what was not reviewed on a partial review (CA2)", () => {
    const scope = selectScope([
      file("a.ts"),
      file("bun.lock"),
      file("img.png", { patch: undefined }),
    ]);
    const text = body([], scope);
    expect(text).toContain("**Partial review: 2 files were NOT reviewed.**");
    expect(text).toContain("`bun.lock`: generated or lock file");
    expect(text).toContain("`img.png`: no text diff available");
    expect(text).toContain("Reviewed 1 file");
  });

  it("lists non-blocking findings that could not be inline", () => {
    const text = body([
      finding({
        severity: "important",
        title: "Floating",
        file: "src/a.ts",
        line: 99,
      }),
    ]);
    expect(text).toContain("Not posted inline");
    expect(text).toContain("Important `src/a.ts:99` — **Floating**");
  });

  it("explains the verdict rule and the limits of an automated review", () => {
    const text = body([]);
    expect(text).toContain("computed by code and not by the model");
    expect(text).toContain("does not replace human review");
  });

  it("stays under the GitHub limit and keeps verdict and blockers (huge review)", () => {
    const findings: ReviewFinding[] = [
      finding({
        severity: "blocking",
        title: "Keep me",
        message: "x".repeat(900),
      }),
      ...Array.from({ length: 200 }, (_, i) =>
        finding({
          severity: "important",
          title: `T${i}`,
          message: "y".repeat(900),
        }),
      ),
    ];
    const files = Array.from({ length: 400 }, (_, i) =>
      file(`f${i}.bin`, { patch: undefined }),
    );
    const scope = selectScope([file("src/a.ts"), ...files]);
    const text = body(findings, scope);
    expect(text.length).toBeLessThanOrEqual(REVIEW_BODY_MAX_CHARS);
    expect(text).toContain("## Code review: Rejected");
    expect(text).toContain("**Keep me**");
  });

  it("neutralizes model text in the body", () => {
    const text = body([
      finding({ severity: "blocking", title: "x", message: "cc @team <b>" }),
    ]);
    expect(text).not.toContain("@team");
    expect(text).not.toContain("<b>");
  });
});

describe("notices (CA11)", () => {
  it("failure notice says there is no verdict and nothing partial", () => {
    const text = renderFailureNotice({
      reason: "The model job failed.",
      commitSha: "abcdef1234",
      now,
      runUrl: "https://example.test/run/1",
    });
    expect(text).toContain(FAILURE_MARKER);
    expect(text).toContain("no verdict");
    expect(text).toContain("No partial review was published");
    expect(text).not.toContain(REVIEW_MARKER);
    expect(text).not.toMatch(/Approved|Rejected/);
  });

  it("resolved notice keeps the failure marker so it is found and updated", () => {
    expect(renderResolvedNotice(now)).toContain(FAILURE_MARKER);
  });
});
