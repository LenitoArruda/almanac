import { describe, expect, it } from "vitest";
import { ReviewOutputError, parseReviewOutput } from "./model-output.js";

const ok = (findings: unknown[] = [], extra: object = {}) =>
  JSON.stringify({ summary: "A summary.", findings, ...extra });

describe("parseReviewOutput (CA11)", () => {
  it("parses a valid answer", () => {
    const out = parseReviewOutput(
      ok([
        {
          file: "src/a.ts",
          line: 12,
          severity: "blocking",
          title: "SQL injection",
          message: "User input reaches the query.",
          suggestion: "Use a parameter.",
        },
      ]),
    );
    expect(out.summary).toBe("A summary.");
    expect(out.findings).toEqual([
      {
        severity: "blocking",
        title: "SQL injection",
        message: "User input reaches the query.",
        suggestion: "Use a parameter.",
        file: "src/a.ts",
        line: 12,
        source: "model",
      },
    ]);
  });

  it("accepts a fenced answer and prose around it", () => {
    expect(
      parseReviewOutput(`Here it is:\n\`\`\`json\n${ok()}\n\`\`\``).findings,
    ).toEqual([]);
    expect(parseReviewOutput(`${ok()}\nDone.`).findings).toEqual([]);
  });

  it("accepts a clean review with no findings", () => {
    expect(parseReviewOutput(ok()).findings).toEqual([]);
  });

  it.each([
    ["empty", ""],
    ["whitespace", "  \n"],
    ["prose", "I could not review this."],
    ["broken json", '{"summary": "x", "findings": ['],
    ["no findings array", JSON.stringify({ summary: "x" })],
    ["findings not an array", JSON.stringify({ summary: "x", findings: {} })],
    ["no summary", JSON.stringify({ findings: [] })],
    ["array root", "[]"],
  ])("fails on %s (never an Approved fall-through)", (_name, raw) => {
    expect(() => parseReviewOutput(raw)).toThrow(ReviewOutputError);
  });

  it("ignores a verdict field", () => {
    const out = parseReviewOutput(ok([], { verdict: "Approved" }));
    expect(out).not.toHaveProperty("verdict");
  });

  it("keeps an unknown severity as important instead of dropping it", () => {
    const out = parseReviewOutput(
      ok([{ severity: "critical", title: "t", message: "m" }]),
    );
    expect(out.findings[0]?.severity).toBe("important");
  });

  it("drops an invalid line but keeps the finding", () => {
    const out = parseReviewOutput(
      ok([
        {
          file: "a.ts",
          line: "12",
          severity: "minor",
          title: "t",
          message: "m",
        },
        {
          file: "a.ts",
          line: -3,
          severity: "suggestion",
          title: "t2",
          message: "m",
        },
        { line: 4, severity: "suggestion", title: "t3", message: "m" },
      ]),
    );
    expect(out.findings.map((f) => f.line)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    expect(out.findings).toHaveLength(3);
  });

  it("normalizes ./ and a/ b/ prefixes of paths", () => {
    const out = parseReviewOutput(
      ok([
        {
          file: "b/src/a.ts",
          line: 1,
          severity: "blocking",
          title: "t",
          message: "m",
        },
      ]),
    );
    expect(out.findings[0]?.file).toBe("src/a.ts");
  });

  it("puts blocking findings first so a cap can never cut them", () => {
    const many = Array.from({ length: 150 }, (_, i) => ({
      severity: "suggestion",
      title: `s${i}`,
      message: "m",
    }));
    const out = parseReviewOutput(
      ok([
        ...many,
        { severity: "blocking", title: "late blocker", message: "m" },
      ]),
    );
    expect(out.findings[0]?.title).toBe("late blocker");
    expect(out.findings.length).toBeLessThanOrEqual(100);
  });

  it("drops findings with no text", () => {
    expect(
      parseReviewOutput(ok([{ severity: "blocking" }, 5, null])).findings,
    ).toEqual([]);
  });
});
