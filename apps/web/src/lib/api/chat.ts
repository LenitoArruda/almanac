import { getApiUrl } from "@/lib/env";
import {
  ApiError,
  NETWORK_ERROR,
  signalUnauthorized,
  toApiError,
} from "@/lib/api/client";

export type ChatTurn = { role: "user" | "assistant"; content: string };

/** Events of `POST /chat` (spec 040); mirrors `chat.types.ts` of the API. */
export type ChatEvent =
  | { type: "routing" }
  | {
      type: "agent";
      agentId: string;
      name: string;
      /** The router, or the user through a slash command (spec 041). */
      chosenBy?: "router" | "user";
    }
  | { type: "none"; reason: "no_agents" | "no_match" | "agent_unavailable" }
  | { type: "chunk"; text: string }
  | { type: "approval"; agentId: string; runId: string; plan: string }
  | {
      type: "error";
      code:
        | "invalid_request"
        | "blocked"
        | "rate_limited"
        | "router_unavailable"
        | "run_failed";
      message: string;
    }
  | { type: "done" };

/** Parses the data lines of Server-Sent Events blocks; unknown or malformed blocks are skipped. */
export function parseSseBlock(block: string): ChatEvent | null {
  const data = block
    .split("\n")
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as { type?: unknown };
    return typeof parsed.type === "string" ? (parsed as ChatEvent) : null;
  } catch {
    return null;
  }
}

/**
 * Sends one chat message and reports each event as it arrives. Resolves when
 * the stream ends; rejects with `ApiError` for an HTTP error (the stream never
 * opened) and with an `AbortError` when `signal` aborts.
 */
export async function streamChat(
  body: {
    input: string;
    history: ChatTurn[];
    conversationId: string;
    /** Agent picked with a slash command; the router is skipped (spec 041). */
    agentId?: string;
  },
  onEvent: (event: ChatEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(`${getApiUrl()}/chat`, {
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
      const event = parseSseBlock(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
      if (event) onEvent(event);
      boundary = buffer.indexOf("\n\n");
    }
  }
  const last = parseSseBlock(buffer);
  if (last) onEvent(last);
}
