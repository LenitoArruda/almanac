import { ArrowLeft, Plus, SendHorizontal, Square } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { ChatMessage } from "@/components/chat/chat-message";
import { useChat } from "@/components/chat/use-chat";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";

/**
 * `/chat` (spec 040): a plain conversation, full screen and outside the app
 * shell (no header, sidebar or footer). One way back, top left; the form sits
 * at the bottom. The JEV picks the agent, the answer streams in.
 */
export function ChatPage() {
  const { messages, busy, send, stop, reset, approved, rejected } = useChat();
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ block: "end" });
  }, [messages]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !draft.trim()) return;
    const text = draft;
    setDraft("");
    void send(text);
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
          <Textarea
            aria-label="Message"
            placeholder="Write a message"
            rows={1}
            className="min-h-10 max-h-40 flex-1 resize-none"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          {busy ? (
            <Button type="button" variant="secondary" onClick={stop}>
              <Square aria-hidden="true" className="size-4" />
              Stop
            </Button>
          ) : (
            <Button type="submit" disabled={!draft.trim()}>
              <SendHorizontal aria-hidden="true" className="size-4" />
              Send
            </Button>
          )}
        </div>
      </form>
    </div>
  );
}
