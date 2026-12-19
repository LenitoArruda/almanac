import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api/client";
import { streamChat, type ChatEvent, type ChatTurn } from "@/lib/api/chat";
import type { ChatMessageModel } from "@/components/chat/chat-message";

const MAX_HISTORY_TURNS = 40;
const REVEAL_STEP = 48;
const REVEAL_DELAY_MS = 20;

type Assistant = Extract<ChatMessageModel, { role: "assistant" }>;

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

/** The conversation of the screen as the API wants it: only turns that have text, last 40. */
export function toHistory(messages: ChatMessageModel[]): ChatTurn[] {
  const turns: ChatTurn[] = [];
  for (const message of messages) {
    if (message.role === "user") {
      turns.push({ role: "user", content: message.text });
    } else if (message.text.trim() && message.approval?.state !== "pending") {
      turns.push({ role: "assistant", content: message.text });
    }
  }
  return turns.slice(-MAX_HISTORY_TURNS);
}

const NOTICE: Record<string, string> = {
  router_unavailable:
    "The assistant could not choose an agent right now. Try again.",
  run_failed: "The agent run failed. Try again.",
  rate_limited: "Too many requests. Try again in a moment.",
};

function noticeForHttp(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400)
      return "This message could not be sent. If the conversation is long, start a new one.";
    if (error.status === 429) return NOTICE.rate_limited!;
    return error.message;
  }
  return "Something went wrong. Try again.";
}

/** Conversation state of `/chat` (spec 040): in memory only, gone on reload. */
export function useChat() {
  const [messages, setMessages] = useState<ChatMessageModel[]>([]);
  const [busy, setBusy] = useState(false);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | undefined>(undefined);
  const conversationId = useRef(newId());

  const patch = useCallback(
    (id: string, change: (message: Assistant) => Partial<Assistant>) =>
      setMessages((current) =>
        current.map((message) =>
          message.id === id && message.role === "assistant"
            ? { ...message, ...change(message) }
            : message,
        ),
      ),
    [],
  );

  const applyEvent = useCallback(
    (id: string, event: ChatEvent) => {
      switch (event.type) {
        case "routing":
          patch(id, () => ({ status: "routing" }));
          break;
        case "agent":
          patch(id, () => ({
            agentName: event.name,
            chosenBy: event.chosenBy ?? "router",
            status: "running",
          }));
          break;
        case "none":
          patch(id, () => ({
            status: "none",
            noAgents: event.reason === "no_agents",
            notice:
              event.reason === "no_agents"
                ? "You have no active agents yet."
                : event.reason === "agent_unavailable"
                  ? "That agent is not available. It may be inactive or removed."
                  : "No agent fits that request. Try rephrasing it, or create an agent for it.",
          }));
          break;
        case "chunk":
          patch(id, (m) => ({
            status: "streaming",
            text: m.text + event.text,
          }));
          break;
        case "approval":
          patch(id, () => ({
            status: "done",
            approval: {
              agentId: event.agentId,
              runId: event.runId,
              plan: event.plan,
              state: "pending",
            },
          }));
          break;
        case "error":
          patch(id, () => ({
            status: "error",
            notice:
              event.code === "blocked"
                ? event.message
                : (NOTICE[event.code] ?? "Something went wrong. Try again."),
          }));
          break;
        case "done":
          patch(id, (m) =>
            m.status === "streaming" ? { status: "done" } : {},
          );
          break;
      }
    },
    [patch],
  );

  const send = useCallback(
    async (raw: string, command?: { id: string; name: string }) => {
      const text = raw.trim();
      if (!text || abortRef.current) return;
      const history = toHistory(messagesRef.current);
      const assistantId = newId();
      setMessages((current) => [
        ...current,
        {
          id: newId(),
          role: "user",
          text,
          commandAgent: command?.name ?? null,
        },
        {
          id: assistantId,
          role: "assistant",
          text: "",
          agentName: command?.name ?? null,
          chosenBy: command ? "user" : "router",
          // A command skips the router: no "choosing an agent" step (spec 041, CA7).
          status: command ? "running" : "routing",
          notice: null,
          noAgents: false,
          approval: null,
        },
      ]);
      const controller = new AbortController();
      abortRef.current = controller;
      setBusy(true);
      try {
        await streamChat(
          {
            input: text,
            history,
            conversationId: conversationId.current,
            ...(command ? { agentId: command.id } : {}),
          },
          (event) => applyEvent(assistantId, event),
          controller.signal,
        );
        patch(assistantId, (m) =>
          m.status === "routing" || m.status === "running"
            ? {
                status: "error",
                notice: "The connection was interrupted. Try again.",
              }
            : m.status === "streaming"
              ? { status: "done" }
              : {},
        );
      } catch (error) {
        if (controller.signal.aborted) {
          patch(assistantId, (m) =>
            m.status === "done" || m.status === "error" || m.status === "none"
              ? {}
              : { status: "stopped" },
          );
        } else {
          patch(assistantId, () => ({
            status: "error",
            notice: noticeForHttp(error),
          }));
        }
      } finally {
        abortRef.current = null;
        setBusy(false);
      }
    },
    [applyEvent, patch],
  );

  const stop = useCallback(() => abortRef.current?.abort(), []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    window.clearTimeout(timerRef.current);
    conversationId.current = newId();
    setMessages([]);
  }, []);

  /** An approved run answers once, whole: show it in pieces like the rest of the chat. */
  const approved = useCallback(
    (id: string, output: string) => {
      patch(id, (m) => ({
        approval: m.approval && { ...m.approval, state: "approved" },
        status: "streaming",
        text: "",
      }));
      let shown = 0;
      const step = () => {
        shown = Math.min(output.length, shown + REVEAL_STEP);
        patch(id, () => ({
          text: output.slice(0, shown),
          status: shown >= output.length ? "done" : "streaming",
        }));
        if (shown < output.length) {
          timerRef.current = window.setTimeout(step, REVEAL_DELAY_MS);
        }
      };
      step();
    },
    [patch],
  );

  const rejected = useCallback(
    (id: string) =>
      patch(id, (m) => ({
        approval: m.approval && { ...m.approval, state: "rejected" },
      })),
    [patch],
  );

  useEffect(
    () => () => {
      abortRef.current?.abort();
      window.clearTimeout(timerRef.current);
    },
    [],
  );

  return { messages, busy, send, stop, reset, approved, rejected };
}
