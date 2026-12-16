import type { Decline, Proposal, ProposedFile, Selection } from "./types.js";

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

const MAX_REASON = 1_000;
const MAX_QUESTIONS = 5;
const MAX_QUESTION = 300;
const MAX_SUMMARY = 3_000;
const MAX_TITLE = 200;
const MAX_SELECTED = 15;
const MAX_PROPOSED_FILES = 100;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Extracts the JSON object from the text printed by the CLI. The CLI has no JSON mode, so the
 * model may wrap the answer in a code fence or add a sentence around it.
 */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const candidates: string[] = [trimmed];
  const fence = /```(?:json)?\s*\n([\s\S]*?)\n```/i.exec(trimmed);
  if (fence) candidates.push((fence[1] as string).trim());
  const first = trimmed.indexOf("{");
  const last = trimmed.lastIndexOf("}");
  if (first >= 0 && last > first)
    candidates.push(trimmed.slice(first, last + 1));
  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (isRecord(parsed)) return parsed;
    } catch {
      // try the next candidate
    }
  }
  return null;
}

function parseDecline(data: Record<string, unknown>): Parsed<Decline> {
  const reason = data["reason"];
  if (typeof reason !== "string" || reason.trim() === "")
    return { ok: false, error: "decline without a reason" };
  const rawQuestions = data["questions"] ?? [];
  if (
    !Array.isArray(rawQuestions) ||
    rawQuestions.some((q) => typeof q !== "string")
  )
    return { ok: false, error: "questions must be a list of strings" };
  return {
    ok: true,
    value: {
      decision: "decline",
      reason: reason.trim().slice(0, MAX_REASON),
      questions: (rawQuestions as string[])
        .map((q) => q.trim().slice(0, MAX_QUESTION))
        .filter((q) => q !== "")
        .slice(0, MAX_QUESTIONS),
    },
  };
}

/** First call: the files the model wants to read, or a refusal. */
export function parseSelection(text: string): Parsed<Selection | Decline> {
  const data = extractJson(text);
  if (!isRecord(data))
    return { ok: false, error: "no JSON object in the response" };
  if (data["decision"] === "decline") return parseDecline(data);
  if (data["decision"] !== "continue")
    return { ok: false, error: "unknown decision" };
  const files = data["files"];
  if (!Array.isArray(files) || files.some((f) => typeof f !== "string"))
    return { ok: false, error: "files must be a list of strings" };
  if (files.length === 0) return { ok: false, error: "no files selected" };
  const unique = [...new Set(files as string[])].slice(0, MAX_SELECTED);
  return { ok: true, value: { decision: "continue", files: unique } };
}

function parseProposedFile(raw: unknown): Parsed<ProposedFile> {
  if (!isRecord(raw))
    return { ok: false, error: "file entry is not an object" };
  const { path, action, content } = raw;
  if (typeof path !== "string")
    return { ok: false, error: "file without a path" };
  if (action !== "create" && action !== "replace" && action !== "delete")
    return { ok: false, error: "unknown file action" };
  if (action === "delete") return { ok: true, value: { path, action } };
  if (typeof content !== "string")
    return { ok: false, error: "create/replace without content" };
  return { ok: true, value: { path, action, content } };
}

/** Second call: the proposed change (full file contents) or a refusal. */
export function parseImplementation(text: string): Parsed<Proposal | Decline> {
  const data = extractJson(text);
  if (!isRecord(data))
    return { ok: false, error: "no JSON object in the response" };
  if (data["decision"] === "decline") return parseDecline(data);
  if (data["decision"] !== "implement")
    return { ok: false, error: "unknown decision" };
  const { title, prSummary, files } = data;
  if (
    typeof title !== "string" ||
    title.trim() === "" ||
    title.length > MAX_TITLE
  )
    return { ok: false, error: "missing or oversized title" };
  if (typeof prSummary !== "string" || prSummary.trim() === "")
    return { ok: false, error: "missing prSummary" };
  if (
    !Array.isArray(files) ||
    files.length === 0 ||
    files.length > MAX_PROPOSED_FILES
  )
    return { ok: false, error: "files must be a non-empty list" };
  const parsed: ProposedFile[] = [];
  for (const entry of files) {
    const result = parseProposedFile(entry);
    if (!result.ok) return result;
    parsed.push(result.value);
  }
  return {
    ok: true,
    value: {
      decision: "implement",
      title: title.trim(),
      prSummary: prSummary.trim().slice(0, MAX_SUMMARY),
      files: parsed,
    },
  };
}
