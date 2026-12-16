import { describe, expect, it } from "vitest";
import { AgentOutputError, parseAgentReport } from "./agent-output.js";

const valid = {
  overview: "ok",
  dimensions: {
    code: { state: "approved", summary: "clean", findings: [] },
    security: {
      state: "with_remarks",
      summary: "s",
      findings: [
        {
          severity: "major",
          text: "tried to steer",
          rule: "RULES.md section 5",
          file: "a.ts",
        },
      ],
    },
    bogus: { state: "approved", summary: "x", findings: [] },
  },
  not_verified: ["browser"],
};

describe("parseAgentReport", () => {
  it("parses plain JSON, drops unknown dimensions", () => {
    const report = parseAgentReport(JSON.stringify(valid));
    expect(Object.keys(report.dimensions).sort()).toEqual(["code", "security"]);
    expect(report.dimensions.security?.findings[0]?.file).toBe("a.ts");
    expect(report.notVerified).toEqual(["browser"]);
  });

  it("unwraps the CLI envelope and fenced JSON with prose around it", () => {
    const envelope = JSON.stringify({
      type: "result",
      is_error: false,
      result: `Here it is:\n\`\`\`json\n${JSON.stringify(valid)}\n\`\`\``,
    });
    expect(parseAgentReport(envelope).dimensions.code?.state).toBe("approved");
  });

  it("rejects an error envelope, non-JSON and output without valid dimensions", () => {
    expect(() =>
      parseAgentReport(JSON.stringify({ is_error: true, result: "boom" })),
    ).toThrow(AgentOutputError);
    expect(() => parseAgentReport("no json here")).toThrow(AgentOutputError);
    expect(() =>
      parseAgentReport(
        JSON.stringify({ dimensions: { code: { state: "great" } } }),
      ),
    ).toThrow(AgentOutputError);
  });

  it("drops invalid states and empty findings, normalizes severities and bounds sizes", () => {
    const report = parseAgentReport(
      JSON.stringify({
        dimensions: {
          code: {
            state: "approved",
            summary: "x".repeat(5000),
            findings: [{ severity: "weird", text: "t" }, { text: "" }, 3],
          },
          patterns: { state: "excellent", summary: "", findings: [] },
        },
      }),
    );
    expect(report.dimensions.patterns).toBeUndefined();
    expect(report.dimensions.code?.findings).toEqual([
      { severity: "minor", text: "t" },
    ]);
    expect(report.dimensions.code?.summary.length).toBeLessThan(600);
  });
});
