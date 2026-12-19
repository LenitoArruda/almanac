import type {
  CheckId,
  CheckResult,
  DimensionResult,
  Finding,
} from "./types.js";

/** Commands that decide the "operation" dimension (QA.md section 1). */
const OPERATION_CHECKS: readonly CheckId[] = [
  "install",
  "lint",
  "types",
  "build",
  "evals",
];

function describe(check: CheckResult): string {
  if (check.status === "timed_out") return `\`${check.command}\` timed out`;
  if (check.status === "not_run") {
    return `\`${check.command}\` did not run${check.reason ? ` (${check.reason})` : ""}`;
  }
  return `\`${check.command}\` ${check.status === "passed" ? "passed" : `failed (exit ${check.exitCode ?? "?"})`}`;
}

function failureFindings(checks: CheckResult[]): Finding[] {
  return checks
    .filter(
      (check) => check.status === "failed" || check.status === "timed_out",
    )
    .map((check) => ({
      severity: "critical" as const,
      text: `${describe(check)}.`,
      rule: "QA.md section 2",
    }));
}

function fromChecks(
  id: "operation" | "unit" | "e2e" | "integration",
  checks: CheckResult[],
  passedSummary: string,
  missingReason: string,
): DimensionResult {
  if (checks.length === 0) {
    return { id, state: "not_evaluated", summary: missingReason, findings: [] };
  }
  const failed = checks.filter(
    (check) => check.status === "failed" || check.status === "timed_out",
  );
  if (failed.length > 0) {
    return {
      id,
      state: "failed",
      summary: failed.map(describe).join("; "),
      findings: failureFindings(checks),
    };
  }
  const notRun = checks.filter((check) => check.status === "not_run");
  if (notRun.length > 0) {
    return {
      id,
      state: "not_evaluated",
      summary: notRun.map(describe).join("; "),
      findings: [],
    };
  }
  return { id, state: "approved", summary: passedSummary, findings: [] };
}

/**
 * Spec 023 CA2/CA5: the state of these dimensions comes only from the exit codes of commands that
 * really ran. A command that did not run is "not evaluated", never "approved".
 */
export function deriveCommandDimensions(
  checks: CheckResult[],
): DimensionResult[] {
  const byId = (ids: readonly CheckId[]) =>
    checks.filter((check) => ids.includes(check.id));

  const operation = fromChecks(
    "operation",
    byId(OPERATION_CHECKS),
    "Install, lint, type check, build and evals passed.",
    "No command result was recorded.",
  );
  // An unrecorded command must not let the dimension pass: each member has to be present.
  const missing = OPERATION_CHECKS.filter(
    (id) => !checks.some((check) => check.id === id),
  );
  if (missing.length > 0 && operation.state === "approved") {
    operation.state = "not_evaluated";
    operation.summary = `No result was recorded for: ${missing.join(", ")}.`;
  }

  const unit = fromChecks(
    "unit",
    byId(["unit"]),
    "`bun run test` passed.",
    "`bun run test` has no recorded result.",
  );
  const e2e = fromChecks(
    "e2e",
    byId(["e2e"]),
    "`bun run test:e2e` passed.",
    "`bun run test:e2e` has no recorded result.",
  );

  const integrationCheck = checks.find((check) => check.id === "integration");
  const integration: DimensionResult =
    !integrationCheck || integrationCheck.status === "not_run"
      ? {
          id: "integration",
          state: "not_evaluated",
          summary:
            integrationCheck?.reason ??
            "No integration test suite exists in the repository (no `test:integration` script); this is reported as a gap.",
          findings: [],
        }
      : fromChecks(
          "integration",
          [integrationCheck],
          "`bun run test:integration` passed.",
          "",
        );

  return [operation, unit, integration, e2e];
}
