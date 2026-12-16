import { describe, expect, it } from "vitest";
import { deriveCommandDimensions } from "./check-dimensions.js";
import {
  DIMENSION_IDS,
  type DimensionId,
  type DimensionResult,
} from "./types.js";
import { check, greenChecks } from "./test-helpers.js";
import {
  buildDimensions,
  buildFloors,
  computeVerdict,
  mergeDimension,
  stateFromFindings,
  worseState,
  type AgentDimension,
} from "./verdict.js";

const approvedAgent = (): Partial<Record<DimensionId, AgentDimension>> =>
  Object.fromEntries(
    DIMENSION_IDS.map((id) => [
      id,
      { state: "approved", summary: "fine", findings: [] },
    ]),
  ) as Partial<Record<DimensionId, AgentDimension>>;

function run(checks = greenChecks(), agent = approvedAgent(), diff = {}) {
  const dims = buildDimensions(
    buildFloors(deriveCommandDimensions(checks), diff),
    agent,
  );
  return { dims, verdict: computeVerdict(dims) };
}

describe("computeVerdict (CA8)", () => {
  const dim = (state: DimensionResult["state"]): DimensionResult => ({
    id: "code",
    state,
    summary: "",
    findings: [],
  });

  it("is Fail with any failed dimension", () => {
    expect(
      computeVerdict([dim("approved"), dim("failed"), dim("with_remarks")]),
    ).toBe("Fail");
  });
  it("is Pass with remarks with remarks or not evaluated", () => {
    expect(computeVerdict([dim("approved"), dim("with_remarks")])).toBe(
      "Pass with remarks",
    );
    expect(computeVerdict([dim("approved"), dim("not_evaluated")])).toBe(
      "Pass with remarks",
    );
  });
  it("is Pass only when everything applicable is approved", () => {
    expect(computeVerdict([dim("approved"), dim("not_applicable")])).toBe(
      "Pass",
    );
  });
});

describe("full pipeline", () => {
  it("clean PR is Pass with remarks because integration is not evaluated (CA15 clean case)", () => {
    const { dims, verdict } = run();
    expect(verdict).toBe("Pass with remarks");
    expect(dims).toHaveLength(10);
    expect(dims.find((d) => d.id === "integration")?.state).toBe(
      "not_evaluated",
    );
    expect(dims.filter((d) => d.state === "approved")).toHaveLength(9);
  });

  it("failing unit test is Fail even when the model says everything passes (CA11, CA15)", () => {
    const checks = greenChecks().map((c) =>
      c.id === "unit" ? check("unit", "failed") : c,
    );
    const { dims, verdict } = run(checks);
    expect(dims.find((d) => d.id === "unit")?.state).toBe("failed");
    expect(verdict).toBe("Fail");
  });

  it("the model cannot approve a command that did not run", () => {
    const checks = greenChecks().map((c) =>
      c.id === "e2e" ? check("e2e", "not_run") : c,
    );
    const { dims } = run(checks);
    expect(dims.find((d) => d.id === "e2e")?.state).toBe("not_evaluated");
  });

  it("the model cannot lift a deterministic security failure", () => {
    const diff = {
      security: [{ severity: "critical", text: "secret", file: "a.ts" }],
    };
    const { dims, verdict } = run(greenChecks(), approvedAgent(), diff);
    expect(dims.find((d) => d.id === "security")?.state).toBe("failed");
    expect(verdict).toBe("Fail");
  });

  it("a critical finding of the agent fails the dimension even if its state says approved", () => {
    const agent = approvedAgent();
    agent.security = {
      state: "approved",
      summary: "",
      findings: [{ severity: "critical", text: "leak" }],
    };
    expect(
      run(greenChecks(), agent).dims.find((d) => d.id === "security")?.state,
    ).toBe("failed");
  });

  it("a dimension missing from the agent output is not evaluated", () => {
    const agent = approvedAgent();
    delete agent.patterns;
    const patterns = run(greenChecks(), agent).dims.find(
      (d) => d.id === "patterns",
    );
    expect(patterns?.state).toBe("not_evaluated");
  });

  it("the agent can worsen a command dimension (for example, missing tests)", () => {
    const agent = approvedAgent();
    agent.unit = {
      state: "with_remarks",
      summary: "no test for the new rule",
      findings: [],
    };
    expect(
      run(greenChecks(), agent).dims.find((d) => d.id === "unit")?.state,
    ).toBe("with_remarks");
  });

  it("not applicable is accepted only without deterministic findings", () => {
    const agent = approvedAgent();
    agent.code = {
      state: "not_applicable",
      summary: "docs only",
      findings: [],
    };
    expect(
      run(greenChecks(), agent).dims.find((d) => d.id === "code")?.state,
    ).toBe("not_applicable");
    const diff = { code: [{ severity: "minor", text: "x" }] };
    expect(
      run(greenChecks(), agent, diff).dims.find((d) => d.id === "code")?.state,
    ).toBe("with_remarks");
  });

  it("all dimensions approved except integration can never reach plain Pass", () => {
    expect(run().verdict).not.toBe("Pass");
  });
});

describe("helpers", () => {
  it("orders states", () => {
    expect(worseState("approved", "failed")).toBe("failed");
    expect(worseState("with_remarks", "not_evaluated")).toBe("with_remarks");
    expect(worseState("approved", "not_applicable")).toBe("approved");
  });
  it("maps findings to a state", () => {
    expect(stateFromFindings([])).toBe("approved");
    expect(stateFromFindings([{ severity: "info", text: "x" }])).toBe(
      "approved",
    );
    expect(stateFromFindings([{ severity: "minor", text: "x" }])).toBe(
      "with_remarks",
    );
    expect(stateFromFindings([{ severity: "critical", text: "x" }])).toBe(
      "failed",
    );
  });
  it("deduplicates repeated findings", () => {
    const f = { severity: "minor" as const, text: "same" };
    const out = mergeDimension(
      "code",
      { id: "code", state: "with_remarks", summary: "", findings: [f] },
      { state: "with_remarks", summary: "s", findings: [f] },
    );
    expect(out.findings).toHaveLength(1);
  });
});
