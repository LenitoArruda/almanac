import { ArrowLeft, Plus, SendHorizontal, Square } from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { Link } from "react-router";
import { ChatMessage } from "@/components/chat/chat-message";
import {
  SLASH_LISTBOX_ID,
  SlashMenu,
  slashOptionId,
  type SlashMenuStatus,
} from "@/components/chat/slash-menu";
import { useChat } from "@/components/chat/use-chat";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { useAgents } from "@/hooks/agents";
import {
  commandText,
  filterAgents,
  promptAfterCommand,
  slashQuery,
  toSlashAgents,
  type SlashAgent,
} from "@/lib/slash-commands";

/**
 * `/chat` (spec 040): a plain conversation, full screen and outside the app
 * shell (no header, sidebar or footer). One way back, top left; the form sits
 * at the bottom. The JEV picks the agent, the answer streams in.
 */
export function ChatPage() {
  const { messages, busy, send, stop, reset, approved, rejected } = useChat();
  const [draft, setDraft] = useState("");
  // Agent picked from the slash popup; it only counts while the field still
  // carries its command (editing the command undoes the choice, spec 041 CA10).
  const [picked, setPicked] = useState<SlashAgent | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  // The draft the popup was closed for with Esc; typing again reopens it.
  const [dismissedFor, setDismissedFor] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const agentsQuery = useAgents();

  const slashAgents = useMemo(
    () => toSlashAgents(agentsQuery.data ?? []),
    [agentsQuery.data],
  );
  const promptText = promptAfterCommand(draft, picked);
  const command = promptText !== null ? picked : null;
  const query = command ? null : slashQuery(draft);
  const menuOpen = query !== null && dismissedFor !== draft;
  const matches = useMemo(
    () => filterAgents(slashAgents, query ?? ""),
    [slashAgents, query],
  );
  const active = Math.min(activeIndex, Math.max(matches.length - 1, 0));
  const menuStatus: SlashMenuStatus = agentsQuery.isError
    ? "error"
    : agentsQuery.isPending
      ? "loading"
      : "ready";
  const listed = menuOpen && menuStatus === "ready" && matches.length > 0;
  const canSend = command ? Boolean(promptText) : Boolean(draft.trim());

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages]);

  function choose(agent: SlashAgent) {
    setPicked(agent);
    setDraft(commandText(agent));
    setActiveIndex(0);
    fieldRef.current?.focus();
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !canSend) return;
    const text = command ? (promptText ?? "") : draft;
    const chosen = command;
    setDraft("");
    setPicked(null);
    void send(text, chosen ? { id: chosen.id, name: chosen.name } : undefined);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Composing text with an IME: Enter confirms the composition, not the popup.
    if (event.nativeEvent.isComposing) return;
    if (menuOpen) {
      if (event.key === "Escape") {
        event.preventDefault();
        setDismissedFor(draft);
        return;
      }
      if (listed && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        setActiveIndex((active + step + matches.length) % matches.length);
        return;
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        const agent = matches[active];
        if (listed && agent) choose(agent);
        return;
      }
      if (event.key === "Tab" && !event.shiftKey && listed) {
        event.preventDefault();
        const agent = matches[active];
        if (agent) choose(agent);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  return (
    <div className="flex h-dvh flex-col">
      <div className="px-4 pt-3 sm:px-6">
        <Button asChild variant="ghost" className="-ml-2">
          <Link to="/agents">
            <ArrowLeft aria-hidden="true" className="size-4" />
            Back to agents
          </Link>
        </Button>
      </div>

      <main
        id="main"
        className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-6"
        tabIndex={-1}
      >
        <div
          role="log"
          aria-live="polite"
          aria-label="Conversation"
          className="mx-auto flex min-h-full max-w-3xl flex-col gap-5 py-6"
        >
          {messages.length === 0 ? (
            <p className="m-auto text-center text-muted">
              Ask anything. The right agent will answer.
            </p>
          ) : (
            messages.map((message) => (
              <ChatMessage
                key={message.id}
                message={message}
                onApproved={approved}
                onRejected={rejected}
              />
            ))
          )}
          <div ref={endRef} />
        </div>
      </main>

      <form
        onSubmit={submit}
        className="border-t border-line px-4 py-3 sm:px-6"
      >
        <div className="mx-auto flex max-w-3xl items-end gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="New conversation"
            title="New conversation"
            disabled={messages.length === 0}
            onClick={reset}
          >
            <Plus aria-hidden="true" className="size-4" />
          </Button>
          <div className="relative flex-1">
            {menuOpen ? (
              <SlashMenu
                status={menuStatus}
                agents={matches}
                total={slashAgents.length}
                activeIndex={active}
                onSelect={choose}
                onHover={setActiveIndex}
                onRetry={() => void agentsQuery.refetch()}
              />
            ) : null}
            <Textarea
              ref={fieldRef}
              aria-label="Message"
              aria-autocomplete="list"
              aria-controls={listed ? SLASH_LISTBOX_ID : undefined}
              aria-activedescendant={
                listed && matches[active]
                  ? slashOptionId(matches[active].id)
                  : undefined
              }
              placeholder="Write a message, or type / to pick an agent"
              rows={1}
              className="min-h-10 max-h-40 w-full resize-none"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={onKeyDown}
            />
          </div>
          {busy ? (
            <Button type="button" variant="secondary" onClick={stop}>
              <Square aria-hidden="true" className="size-4" />
              Stop
            </Button>
          ) : (
            <Button type="submit" disabled={!canSend}>
              <SendHorizontal aria-hidden="true" className="size-4" />
              Send
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
