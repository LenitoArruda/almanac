import { describe, expect, it } from "vitest";
import {
  computeReviewVerdict,
  dedupeFindings,
  planReview,
} from "./findings.js";
import { sampleScope } from "./test-helpers.js";
import type { ReviewFinding } from "./types.js";

const finding = (overrides: Partial<ReviewFinding> = {}): ReviewFinding => ({
  severity: "suggestion",
  title: "t",
  message: "m",
  source: "model",
  ...overrides,
});

describe("computeReviewVerdict (CA5)", () => {
  it("is Approved with no findings and with only non-blocking ones", () => {
    expect(computeReviewVerdict([])).toBe("Approved");
    expect(
      computeReviewVerdict([
        finding({ severity: "important" }),
        finding({ severity: "suggestion" }),
      ]),
    ).toBe("Approved");
  });

  it("is Rejected with a single blocking finding", () => {
    expect(
      computeReviewVerdict([finding(), finding({ severity: "blocking" })]),
    ).toBe("Rejected");
  });
});

describe("dedupeFindings (CA9)", () => {
  it("collapses repeats on the same line, keeping the most severe", () => {
    const out = dedupeFindings([
      finding({
        file: "a.ts",
        line: 2,
        title: "Null  deref",
        severity: "important",
      }),
      finding({
        file: "a.ts",
        line: 2,
        title: "null deref",
        severity: "blocking",
      }),
      finding({ file: "a.ts", line: 3, title: "null deref" }),
    ]);
    expect(out).toHaveLength(2);
    expect(out.find((f) => f.line === 2)?.severity).toBe("blocking");
  });
});

describe("planReview (CA3)", () => {
  const scope = sampleScope("src/a.ts");

  it("anchors only on lines that are part of the diff", () => {
    const plan = planReview(
      [
        finding({ file: "src/a.ts", line: 2 }),
        finding({ file: "src/a.ts", line: 22, title: "added" }),
        finding({ file: "src/a.ts", line: 10, title: "outside the hunks" }),
        finding({
          file: "src/other.ts",
          line: 2,
          title: "file not in the diff",
        }),
        finding({ title: "no location" }),
      ],
      scope,
    );
    expect(plan.inline.map((f) => f.line)).toEqual([2, 22]);
    expect(plan.inBody.map((f) => f.title)).toEqual([
      "outside the hunks",
      "file not in the diff",
      "no location",
    ]);
  });

  it("never drops a blocking finding that cannot be anchored (CA5)", () => {
    const plan = planReview(
      [finding({ severity: "blocking", file: "src/a.ts", line: 999 })],
      scope,
    );
    expect(plan.inline).toEqual([]);
    expect(plan.inBody).toHaveLength(1);
    expect(computeReviewVerdict(plan.all)).toBe("Rejected");
  });

  it("caps inline comments at 30 with blocking first; the overflow still counts", () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      finding({ file: "src/a.ts", line: 2, title: `s${i}` }),
    );
    const plan = planReview(
      [
        ...many,
        finding({
          severity: "blocking",
          file: "src/a.ts",
          line: 3,
          title: "late",
        }),
      ],
      scope,
    );
    expect(plan.inline).toHaveLength(30);
    expect(plan.inline[0]?.title).toBe("late");
    expect(plan.inBody).toHaveLength(11);
    expect(computeReviewVerdict(plan.all)).toBe("Rejected");
  });

  it("orders blocking, important, suggestion", () => {
    const plan = planReview(
      [
        finding({
          severity: "suggestion",
          title: "c",
          file: "src/a.ts",
          line: 1,
        }),
        finding({
          severity: "blocking",
          title: "a",
          file: "src/a.ts",
          line: 2,
        }),
        finding({
          severity: "important",
          title: "b",
          file: "src/a.ts",
          line: 3,
        }),
      ],
      scope,
    );
    expect(plan.inline.map((f) => f.title)).toEqual(["a", "b", "c"]);
  });
});
