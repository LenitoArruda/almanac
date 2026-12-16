import { AgentOutputError, extractJsonObject } from "../agent-output.js";
import { truncateHead } from "../redact.js";
import {
  REVIEW_SEVERITIES,
  type ReviewFinding,
  type ReviewSeverity,
} from "./types.js";

export class ReviewOutputError extends AgentOutputError {}

export interface ReviewOutput {
  summary: string;
  findings: ReviewFinding[];
}

const MAX_FINDINGS = 100;
const MAX_RAW_FINDINGS = 300;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? truncateHead(value.trim(), max) : "";
}

function normalizePath(value: unknown): string | undefined {
  const raw = text(value, 300)
    .replace(/^\.\//, "")
    .replace(/^[ab]\//, "");
  return raw || undefined;
}

function parseFinding(value: unknown): ReviewFinding | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const title = text(record["title"], 150);
  const message = text(record["message"], 1500);
  if (!title && !message) return null;
  // An unknown severity is kept as a finding, one level below blocking, never dropped.
  const severity: ReviewSeverity = REVIEW_SEVERITIES.includes(
    record["severity"] as ReviewSeverity,
  )
    ? (record["severity"] as ReviewSeverity)
    : "important";
  const finding: ReviewFinding = {
    severity,
    title: title || truncateHead(message, 100),
    message: message || title,
    source: "model",
  };
  const file = normalizePath(record["file"]);
  const line = record["line"];
  if (file) finding.file = file;
  if (file && typeof line === "number" && Number.isInteger(line) && line > 0)
    finding.line = line;
  const suggestion = text(record["suggestion"], 1500);
  if (suggestion) finding.suggestion = suggestion;
  return finding;
}

/**
 * Strict parse of the model answer (spec 022 CA11). An answer that is empty, is not a JSON object
 * or has no `findings` array is a failed review: it must never fall through to an Approved
 * verdict. A `verdict` field, if present, is ignored (the code owns the verdict, CA5/CA8).
 */
export function parseReviewOutput(raw: string): ReviewOutput {
  if (!raw.trim()) throw new ReviewOutputError("The model answer is empty.");
  let parsed: unknown;
  try {
    parsed = extractJsonObject(raw);
  } catch {
    throw new ReviewOutputError("The model answer is not a JSON object.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
    throw new ReviewOutputError("The model answer is not a JSON object.");
  const root = parsed as Record<string, unknown>;
  if (!Array.isArray(root["findings"]))
    throw new ReviewOutputError("The model answer has no findings array.");
  if (typeof root["summary"] !== "string")
    throw new ReviewOutputError("The model answer has no summary.");
  // Blocking first, so the cap can never cut a blocking finding before a minor one.
  const findings = root["findings"]
    .slice(0, MAX_RAW_FINDINGS)
    .map(parseFinding)
    .filter((finding): finding is ReviewFinding => finding !== null)
    .sort(
      (a, b) =>
        REVIEW_SEVERITIES.indexOf(a.severity) -
        REVIEW_SEVERITIES.indexOf(b.severity),
    )
    .slice(0, MAX_FINDINGS);
  return { summary: text(root["summary"], 1500), findings };
}
