import { describe, expect, it } from "vitest";
import { deriveCommandDimensions } from "./check-dimensions.js";
import { check, greenChecks } from "./test-helpers.js";

const byId = (checks: ReturnType<typeof greenChecks>, id: string) =>
  deriveCommandDimensions(checks).find((dimension) => dimension.id === id);

describe("deriveCommandDimensions", () => {
  it("approves what ran and passed; integration is not evaluated without a suite (CA5)", () => {
    const dims = deriveCommandDimensions(greenChecks());
    expect(dims.map((d) => `${d.id}:${d.state}`)).toEqual([
      "operation:approved",
      "unit:approved",
      "integration:not_evaluated",
      "e2e:approved",
    ]);
    expect(byId(greenChecks(), "integration")?.summary).toMatch(
      /no integration test suite/i,
    );
  });

  it("fails unit when the tests fail, with evidence in the findings", () => {
    const checks = greenChecks().map((c) =>
      c.id === "unit" ? check("unit", "failed") : c,
    );
    const unit = byId(checks, "unit");
    expect(unit?.state).toBe("failed");
    expect(unit?.findings[0]?.severity).toBe("critical");
    expect(unit?.summary).toContain("failed (exit 1)");
  });

  it("fails operation when any member fails, even if another did not run", () => {
    const checks = greenChecks().map((c) =>
      c.id === "build"
        ? check("build", "failed")
        : c.id === "evals"
          ? check("evals", "not_run")
          : c,
    );
    expect(byId(checks, "operation")?.state).toBe("failed");
  });

  it("a timeout counts as failure", () => {
    const checks = greenChecks().map((c) =>
      c.id === "e2e" ? check("e2e", "timed_out") : c,
    );
    expect(byId(checks, "e2e")?.state).toBe("failed");
  });

  it("never approves a command that did not run (CA2)", () => {
    const checks = greenChecks().map((c) =>
      c.id === "e2e"
        ? check("e2e", "not_run", { reason: "service unavailable" })
        : c,
    );
    const e2e = byId(checks, "e2e");
    expect(e2e?.state).toBe("not_evaluated");
    expect(e2e?.summary).toContain("service unavailable");
  });

  it("with no recorded results nothing is approved", () => {
    const dims = deriveCommandDimensions([]);
    expect(dims.every((d) => d.state === "not_evaluated")).toBe(true);
  });

  it("operation is not approved when one member has no record", () => {
    const checks = greenChecks().filter((c) => c.id !== "evals");
    expect(byId(checks, "operation")?.state).toBe("not_evaluated");
  });

  it("approves integration when a suite exists and passes", () => {
    const checks = greenChecks().map((c) =>
      c.id === "integration" ? check("integration", "passed") : c,
    );
    expect(byId(checks, "integration")?.state).toBe("approved");
  });
});
