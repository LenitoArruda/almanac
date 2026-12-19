import { truncateHead } from "./redact.js";
import {
  DIMENSION_IDS,
  DIMENSION_STATES,
  SEVERITIES,
  type DimensionId,
  type DimensionState,
  type Finding,
  type Severity,
} from "./types.js";
import type { AgentDimension } from "./verdict.js";

export interface AgentReport {
  overview: string;
  dimensions: Partial<Record<DimensionId, AgentDimension>>;
  notVerified: string[];
}

export class AgentOutputError extends Error {}

const MAX_FINDINGS = 15;

function asString(value: unknown, max: number): string {
  return typeof value === "string" ? truncateHead(value.trim(), max) : "";
}

/** Pulls the JSON object out of a model answer (plain, fenced or surrounded by prose). */
export function extractJsonObject(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start)
    throw new AgentOutputError("No JSON object in the agent output.");
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    throw new AgentOutputError("The agent output is not valid JSON.");
  }
}

/** Unwraps `claude -p --output-format json` (object with a `result` string) when present. */
export function unwrapCliOutput(raw: string): string {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      if (record["is_error"] === true)
        throw new AgentOutputError("The agent reported an error.");
      if (typeof record["result"] === "string") return record["result"];
    }
  } catch (error) {
    if (error instanceof AgentOutputError) throw error;
  }
  return raw;
}

function parseFinding(value: unknown): Finding | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const severity = SEVERITIES.includes(record["severity"] as Severity)
    ? (record["severity"] as Severity)
    : "minor";
  const text = asString(record["text"], 400);
  if (!text) return null;
  const finding: Finding = { severity, text };
  const rule = asString(record["rule"], 120);
  const file = asString(record["file"], 200);
  if (rule) finding.rule = rule;
  if (file) finding.file = file;
  return finding;
}

/** Strict validation (spec 023 CA11): unknown dimensions and states are dropped, never trusted. */
export function parseAgentReport(raw: string): AgentReport {
  const parsed = extractJsonObject(unwrapCliOutput(raw));
  if (!parsed || typeof parsed !== "object")
    throw new AgentOutputError("The agent output is not an object.");
  const root = parsed as Record<string, unknown>;
  const dims = root["dimensions"];
  if (!dims || typeof dims !== "object")
    throw new AgentOutputError("The agent output has no dimensions.");

  const dimensions: Partial<Record<DimensionId, AgentDimension>> = {};
  for (const id of DIMENSION_IDS) {
    const entry = (dims as Record<string, unknown>)[id];
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    if (!DIMENSION_STATES.includes(record["state"] as DimensionState)) continue;
    const findings = (
      Array.isArray(record["findings"]) ? record["findings"] : []
    )
      .slice(0, MAX_FINDINGS)
      .map(parseFinding)
      .filter((finding): finding is Finding => finding !== null);
    dimensions[id] = {
      state: record["state"] as DimensionState,
      summary: asString(record["summary"], 500),
      findings,
    };
  }
  if (Object.keys(dimensions).length === 0) {
    throw new AgentOutputError("The agent output has no valid dimension.");
  }
  const notVerified = (
    Array.isArray(root["not_verified"]) ? root["not_verified"] : []
  )
    .slice(0, 10)
    .map((item) => asString(item, 300))
    .filter(Boolean);
  return {
    overview: asString(root["overview"], 1000),
    dimensions,
    notVerified,
  };
}
