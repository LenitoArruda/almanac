import {
  COMMAND_DIMENSIONS,
  DIMENSION_IDS,
  type DimensionId,
  type DimensionResult,
  type DimensionState,
  type Finding,
  type Verdict,
} from "./types.js";

const RANK: Record<DimensionState, number> = {
  approved: 0,
  not_applicable: 0,
  not_evaluated: 1,
  with_remarks: 2,
  failed: 3,
};

/** The worse of two states; on a tie the first wins. */
export function worseState(
  a: DimensionState,
  b: DimensionState,
): DimensionState {
  return RANK[b] > RANK[a] ? b : a;
}

/** critical -> failed (spec CA6); major/minor -> with remarks; info -> no effect. */
export function stateFromFindings(
  findings: readonly Finding[],
): DimensionState {
  if (findings.some((finding) => finding.severity === "critical"))
    return "failed";
  if (
    findings.some(
      (finding) => finding.severity === "major" || finding.severity === "minor",
    )
  ) {
    return "with_remarks";
  }
  return "approved";
}

function isCommandDimension(id: DimensionId): boolean {
  return (COMMAND_DIMENSIONS as readonly string[]).includes(id);
}

function dedupe(findings: Finding[]): Finding[] {
  const seen = new Set<string>();
  return findings.filter((finding) => {
    const key = `${finding.severity}|${finding.file ?? ""}|${finding.text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export interface AgentDimension {
  state: DimensionState;
  summary: string;
  findings: Finding[];
}

/**
 * Joins the deterministic floor with the agent's assessment of one dimension.
 *
 * The model can only make a dimension worse (spec CA2, CA11): a failed command stays failed and a
 * command that did not run stays "not evaluated", whatever the model says. For command dimensions
 * only a "with remarks" or "failed" opinion counts; "approved" or "not applicable" is ignored.
 */
export function mergeDimension(
  id: DimensionId,
  floor: DimensionResult | undefined,
  agent: AgentDimension | undefined,
): DimensionResult {
  const floorFindings = floor?.findings ?? [];
  const agentFindings = agent?.findings ?? [];
  const findings = dedupe([...floorFindings, ...agentFindings]);

  if (isCommandDimension(id)) {
    let state: DimensionState = floor?.state ?? "not_evaluated";
    if (agent && (agent.state === "with_remarks" || agent.state === "failed")) {
      state = worseState(state, agent.state);
    }
    state = worseState(state, stateFromFindings(findings));
    const summary = [floor?.summary, agent?.summary].filter(Boolean).join(" ");
    return { id, state, summary: summary || "No result.", findings };
  }

  const floorState = floor?.state ?? stateFromFindings(floorFindings);
  if (!agent) {
    const state = worseState(
      "not_evaluated",
      worseState(floorState, stateFromFindings(findings)),
    );
    return {
      id,
      state,
      summary: floor?.summary || "The QA agent did not assess this dimension.",
      findings,
    };
  }

  let agentState = agent.state;
  // "Not applicable" is only believable when nothing deterministic was found.
  if (
    agentState === "not_applicable" &&
    (floorState !== "approved" || findings.length > 0)
  ) {
    agentState = "approved";
  }
  let state = worseState(floorState, agentState);
  state = worseState(state, stateFromFindings(findings));
  if (agentState === "not_applicable" && state === "approved")
    state = "not_applicable";
  return {
    id,
    state,
    summary: agent.summary || floor?.summary || "No summary.",
    findings,
  };
}

/** Builds the ten dimension results in display order. */
export function buildDimensions(
  floors: readonly DimensionResult[],
  agent: Partial<Record<DimensionId, AgentDimension>>,
): DimensionResult[] {
  return DIMENSION_IDS.map((id) =>
    mergeDimension(
      id,
      floors.find((floor) => floor.id === id),
      agent[id],
    ),
  );
}

/** Spec 023 CA8. "Not applicable" does not count. */
export function computeVerdict(
  dimensions: readonly DimensionResult[],
): Verdict {
  if (dimensions.some((dimension) => dimension.state === "failed"))
    return "Fail";
  if (
    dimensions.some(
      (dimension) =>
        dimension.state === "with_remarks" ||
        dimension.state === "not_evaluated",
    )
  ) {
    return "Pass with remarks";
  }
  return "Pass";
}

/**
 * Deterministic floors of all dimensions: command results plus the findings of the diff scan.
 * Qualitative dimensions get a floor only when the scan found something.
 */
export function buildFloors(
  commandDimensions: readonly DimensionResult[],
  diffFindings: Partial<Record<DimensionId, Finding[]>>,
): DimensionResult[] {
  const floors: DimensionResult[] = commandDimensions.map((dimension) => ({
    ...dimension,
    findings: [...dimension.findings, ...(diffFindings[dimension.id] ?? [])],
  }));
  for (const id of DIMENSION_IDS) {
    if (isCommandDimension(id)) continue;
    const findings = diffFindings[id] ?? [];
    floors.push({
      id,
      state: stateFromFindings(findings),
      summary: "",
      findings,
    });
  }
  return floors;
}
