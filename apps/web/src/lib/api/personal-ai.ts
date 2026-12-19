import { getApiUrl } from "@/lib/env";
import {
  ApiError,
  NETWORK_ERROR,
  apiRequest,
  signalUnauthorized,
  toApiError,
} from "@/lib/api/client";

export type PersonalAiTurn = { role: "user" | "assistant"; content: string };

/** Events of `POST /personal-ai/messages` (spec 042); the SSE event name equals `type`. */
export type PersonalAiEvent =
  | { type: "thinking" }
  | { type: "chunk"; text: string }
  | { type: "error"; code: string; message: string }
  | { type: "done" };

export type VoiceReply = {
  transcript: string;
  text: string;
  /** Base64 audio, or null when the voice reply could not be produced. */
  audio: string | null;
  mime: string | null;
};

export type MemoryCategory = "preference" | "pattern" | "fact" | "decision";
export type MemoryOrigin = "user" | "agent" | "pattern";

export type PersonalAiMemory = {
  id: string;
  category: MemoryCategory;
  content: string;
  origin: MemoryOrigin;
  createdAt: string;
  updatedAt: string;
};

export type AuditEntry = {
  id: string;
  kind: string;
  outcome: "ok" | "denied" | "error";
  summary: string;
  createdAt: string;
};

/** Error of a voice request: carries the API's `code` and a user-facing message. */
export class VoiceRequestError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "VoiceRequestError";
    this.code = code;
  }
}

const EVENT_TYPES = new Set(["thinking", "chunk", "error", "done"]);

/** Parses the data lines of one Server-Sent Events block; unknown or malformed blocks are skipped. */
export function parsePersonalAiBlock(block: string): PersonalAiEvent | null {
  const data = block
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as { type?: unknown };
    return typeof parsed.type === "string" && EVENT_TYPES.has(parsed.type)
      ? (parsed as PersonalAiEvent)
      : null;
  } catch {
    return null;
  }
}

export async function getPersonalAiStatus(): Promise<{ available: boolean }> {
  try {
    return await apiRequest<{ available: boolean }>(
      "GET",
      "/personal-ai/status",
    );
  } catch (error) {
    // The module is simply not there for this deployment/account.
    if (error instanceof ApiError && error.status === 404) {
      return { available: false };
    }
    throw error;
  }
}

/**
 * Sends one text message and reports each event as it arrives. Resolves when
 * the stream ends; rejects with `ApiError` for an HTTP error and with an
 * `AbortError` when `signal` aborts.
 */
export async function streamPersonalAi(
  body: { input: string; history?: PersonalAiTurn[] },
  onEvent: (event: PersonalAiEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${getApiUrl()}/personal-ai/messages`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw NETWORK_ERROR();
  }

  if (!response.ok) {
    const error = await toApiError(response);
    if (response.status === 401) signalUnauthorized();
    throw error;
  }
  if (!response.body)
    throw new ApiError({
      status: 0,
      kind: "network",
      message: "The response had no body.",
    });

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
    let boundary = buffer.indexOf("\n\n");
    while (boundary !== -1) {
      const event = parsePersonalAiBlock(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
      if (event) onEvent(event);
      boundary = buffer.indexOf("\n\n");
    }
  }
  const last = parsePersonalAiBlock(buffer);
  if (last) onEvent(last);
}

function extensionFor(mime: string): string {
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4") || mime.includes("aac")) return "m4a";
  if (mime.includes("wav")) return "wav";
  return "webm";
}

/** Sends a recorded voice message (multipart) and returns the transcript, the text and the spoken reply. */
export async function sendVoiceMessage(
  input: {
    audio: Blob;
    durationSeconds: number;
    history?: PersonalAiTurn[];
  },
  signal: AbortSignal,
): Promise<VoiceReply> {
  const form = new FormData();
  form.append(
    "audio",
    input.audio,
    `voice.${extensionFor(input.audio.type || "audio/webm")}`,
  );
  form.append("durationSeconds", String(input.durationSeconds));
  if (input.history && input.history.length > 0) {
    form.append("history", JSON.stringify(input.history));
  }

  let response: Response;
  try {
    response = await fetch(`${getApiUrl()}/personal-ai/voice`, {
      method: "POST",
      credentials: "include",
      body: form,
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw NETWORK_ERROR();
  }

  if (!response.ok) {
    if (response.status === 401) signalUnauthorized();
    const body = (await response.json().catch(() => ({}))) as {
      code?: unknown;
      message?: unknown;
    };
    throw new VoiceRequestError(
      typeof body.code === "string" ? body.code : "run_failed",
      typeof body.message === "string"
        ? body.message
        : "The voice message could not be processed. Try again.",
    );
  }
  return (await response.json()) as VoiceReply;
}

export async function listMemories(): Promise<PersonalAiMemory[]> {
  const body = await apiRequest<{ memories: PersonalAiMemory[] }>(
    "GET",
    "/personal-ai/memories",
  );
  return body.memories;
}

export function updateMemory(
  id: string,
  content: string,
): Promise<PersonalAiMemory> {
  return apiRequest<PersonalAiMemory>(
    "PATCH",
    `/personal-ai/memories/${encodeURIComponent(id)}`,
    { content },
  );
}

export function deleteMemory(id: string): Promise<void> {
  return apiRequest<void>(
    "DELETE",
    `/personal-ai/memories/${encodeURIComponent(id)}`,
  );
}

export async function listAudit(): Promise<AuditEntry[]> {
  const body = await apiRequest<{ entries: AuditEntry[] }>(
    "GET",
    "/personal-ai/audit",
  );
  return body.entries;
}
