import { describe, expect, it } from "vitest";
import { deriveCommandDimensions } from "./check-dimensions.js";
import {
  COMMENT_MAX_CHARS,
  MARKER,
  renderFailureNotice,
  renderForkNotice,
  renderQaComment,
} from "./comment.js";
import { check, greenChecks } from "./test-helpers.js";
import {
  DIMENSION_IDS,
  DIMENSION_LABELS,
  type DimensionResult,
} from "./types.js";
import { buildDimensions, buildFloors, computeVerdict } from "./verdict.js";

const now = new Date("2026-12-15T12:00:00Z");

function input(
  checks = greenChecks(),
  findings: Record<string, never[]> | object = {},
) {
  const dimensions = buildDimensions(
    buildFloors(deriveCommandDimensions(checks), findings),
    {},
  );
  return {
    verdict: computeVerdict(dimensions),
    dimensions,
    checks,
    commitSha: "abcdef1234567890",
    now,
    runUrl: "https://example.test/run/1",
  };
}

describe("renderQaComment", () => {
  it("carries marker, verdict at the top, commit, time and all ten dimensions (CA3, CA8, CA9)", () => {
    const body = renderQaComment(input());
    expect(body.startsWith(MARKER)).toBe(true);
    expect(body.indexOf("QA verdict: Pass with remarks")).toBeLessThan(
      body.indexOf("| Dimension"),
    );
    expect(body).toContain("abcdef123456");
    expect(body).toContain("2026-12-15T12:00:00.000Z");
    for (const id of DIMENSION_IDS)
      expect(body).toContain(DIMENSION_LABELS[id]);
    expect(body).toContain("Not verified");
  });

  it("shows the failed command output in a safe fence", () => {
    const checks = greenChecks().map((c) =>
      c.id === "unit"
        ? check("unit", "failed", {
            outputTail: "FAIL a.spec.ts\n```\n<!-- almanac-pr-qa --> @victim",
          })
        : c,
    );
    const body = renderQaComment(input(checks));
    expect(body).toContain("QA verdict: Fail");
    expect(body).toContain("FAIL a.spec.ts");
    expect(body.split(MARKER)).toHaveLength(2); // the marker appears once
    expect(body).toContain("````text");
  });

  it("neutralizes mentions and HTML coming from findings", () => {
    const dims: DimensionResult[] = input().dimensions.map((d) =>
      d.id === "security"
        ? {
            ...d,
            findings: [{ severity: "major", text: "hi @someone <script>" }],
          }
        : d,
    );
    const body = renderQaComment({ ...input(), dimensions: dims });
    expect(body).not.toContain("@someone");
    expect(body).not.toContain("<script>");
  });

  it("stays within the size limit with the verdict and table intact (CA12)", () => {
    const big = "x".repeat(40000);
    const checks = greenChecks().map((c) =>
      c.id === "unit" ? check("unit", "failed", { outputTail: big }) : c,
    );
    const dims: DimensionResult[] = input(checks).dimensions.map((d) => ({
      ...d,
      findings: Array.from({ length: 15 }, (_, i) => ({
        severity: "minor" as const,
        text: `finding ${i} ${"y".repeat(300)}`,
      })),
    }));
    const body = renderQaComment({ ...input(checks), dimensions: dims });
    expect(body.length).toBeLessThanOrEqual(COMMENT_MAX_CHARS);
    expect(body).toContain("QA verdict: Fail");
    expect(body).toContain("| Dimension");
  });

  it("hard-truncates when even the minimum does not fit", () => {
    const body = renderQaComment(input(), 800);
    expect(body.length).toBeLessThanOrEqual(800);
    expect(body).toContain("truncated");
    expect(body.startsWith(MARKER)).toBe(true);
  });
});

describe("notices", () => {
  it("fork notice is short, explains the reason and keeps the marker (CA1)", () => {
    const body = renderForkNotice("abcdef1234567890", now);
    expect(body.startsWith(MARKER)).toBe(true);
    expect(body).toContain("fork");
    expect(body.length).toBeLessThan(900);
  });

  it("failure notice has no verdict and lists what was evaluated (CA13)", () => {
    const body = renderFailureNotice({
      reason: "checks: failure",
      commitSha: "abcdef1234567890",
      now,
      checks: greenChecks().slice(0, 2),
    });
    expect(body).toContain("No verdict was produced");
    expect(body).not.toMatch(/Verdict: (Pass|Fail)/);
    expect(body).toContain("bun run lint");
    expect(
      renderFailureNotice({ reason: "x", commitSha: "abc", now }),
    ).toContain("Nothing was evaluated");
  });
});
