import { Play, RotateCcw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Markdown } from "@/components/ui/markdown";
import { Button } from "@/components/ui/button";
import { ElapsedTimer } from "@/components/ui/elapsed-timer";
import { FieldError, Hint, Label, Textarea } from "@/components/ui/field";
import { useRunAgent } from "@/hooks/agents";
import { ApiError } from "@/lib/api/client";
import { isRunPending } from "@/lib/api/types";
import type { Agent, ConversationTurn } from "@/lib/api/types";
import { ApprovalPrompt } from "@/components/agents/approval-prompt";
import { needsReply, newConversationId } from "@/lib/format";
import { describeGuardrailError } from "@/lib/guardrails";
import { describeLimitError } from "@/lib/run-limits";

function runErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const limit = describeLimitError(error);
    if (limit) return limit;
    const blocked = describeGuardrailError(error);
    if (blocked) return blocked;
    if (error.status === 409)
      return "Only active agents can run. Set the status to Active in Edit agent.";
    if (error.status === 502)
      return "The agent run failed. Check the model settings and the API provider key, then try again.";
    return error.message;
  }
  return "Unexpected error.";
}

/** A run that stopped after planning and waits for a decision (spec 015). */
type PendingApproval = {
  runId: string;
  plan: string;
  input: string;
  continuing: boolean;
  conversationId: string;
};

/** Maximum earlier turns the API accepts; older turns are dropped first. */
const MAX_HISTORY_TURNS = 40;

function Turn({ turn }: { turn: ConversationTurn }) {
  const fromUser = turn.role === "user";
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">{fromUser ? "You" : "Output"}</p>
      <div
        tabIndex={0}
        className={
          fromUser
            ? "max-h-60 overflow-auto rounded-md border border-line bg-surface p-3 text-sm"
            : "max-h-96 overflow-auto rounded-md border border-line bg-paper p-3 text-sm"
        }
      >
        <Markdown>{turn.content || "(empty response)"}</Markdown>
      </div>
    </div>
  );
}

/** Spec 033: the "Open in 3D" toggle, shown only where the page offers it. */
export type OpenIn3d = {
  enabled: boolean;
  onChange: (on: boolean) => void;
  /** No WebGL: the toggle explains and the run stays on the page. */
  available: boolean;
  /** Hands a fresh prompt to the office; false means it could not and the run stays here. */
  onOpen: (input: string) => boolean;
};

/** A prompt handed over by the agent page, run once as soon as the panel opens. */
export type AutoRun = { input: string; onStarted: () => void };

export function AgentRunPanel({
  agent,
  openIn3d,
  autoRun,
}: {
  agent: Agent;
  openIn3d?: OpenIn3d;
  autoRun?: AutoRun;
}) {
  const [prompt, setPrompt] = useState("");
  const [inputError, setInputError] = useState<string | undefined>();
  // The conversation lives in the browser; each run sends the earlier turns.
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [conversationId, setConversationId] = useState(newConversationId);
  // Lets the user keep talking after an answer that did not ask anything.
  const [forceReply, setForceReply] = useState(false);
  const [pending, setPending] = useState<PendingApproval | null>(null);
  const [rejected, setRejected] = useState(false);
  const mutation = useRunAgent(agent.id);
  const fieldId = useId();
  const active = agent.status === "active";
  const lastAnswer = turns.at(-1)?.content ?? "";
  // The reply box appears only when the agent asked something (or the user opted in).
  const replying = turns.length > 0 && (forceReply || needsReply(lastAnswer));

  function submit(override?: string) {
    if (mutation.isPending || !active || pending) return;
    const text = override ?? prompt;
    if (!text.trim()) {
      setInputError(
        replying
          ? "Enter your reply to the agent."
          : "Enter something to ask the agent.",
      );
      return;
    }
    setInputError(undefined);
    // A fresh prompt goes to the 3D office when the toggle is on and the scene works.
    if (override === undefined && !replying && openIn3d?.enabled) {
      if (openIn3d.available && openIn3d.onOpen(text)) return;
    }
    const input = text;
    // Without a pending question, a new prompt starts a fresh conversation.
    const continuing = replying;
    const history = continuing ? turns.slice(-MAX_HISTORY_TURNS) : [];
    const id = continuing ? conversationId : newConversationId();
    setPrompt("");
    setRejected(false);
    mutation.mutate(
      { input, history, conversationId: id },
      {
        onSuccess: (data) => {
          if (isRunPending(data)) {
            // Nothing ran yet: the user must approve the plan first.
            setPending({
              runId: data.runId,
              plan: data.plan,
              input,
              continuing,
              conversationId: id,
            });
            return;
          }
          answered(input, data.output, continuing, id);
        },
      },
    );
  }

  // Runs the prompt handed over by the agent page, exactly once (a ref survives the
  // development double-effect; the caller clears its copy in onStarted).
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoRun || autoStarted.current) return;
    autoStarted.current = true;
    autoRun.onStarted();
    // An inactive agent starts nothing; the panel already says why (the hint below).
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starting the handed-over run once is the point of this effect
    if (active) submit(autoRun.input);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once per hand-off
  }, [autoRun]);

  function answered(
    input: string,
    output: string,
    continuing: boolean,
    id: string,
  ) {
    setConversationId(id);
    setForceReply(false);
    setTurns((current) => [
      ...(continuing ? current : []),
      { role: "user", content: input },
      { role: "assistant", content: output },
    ]);
  }

  function restart() {
    setPending(null);
    setRejected(false);
    setTurns([]);
    setConversationId(newConversationId());
    setForceReply(false);
    setPrompt("");
    setInputError(undefined);
    mutation.reset();
  }

  return (
    <form
      noValidate
      className="space-y-3 rounded-md border border-line bg-surface p-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={fieldId} className="font-mono text-sm">
          {replying ? "Reply" : "Run"}
        </Label>
        {replying ? (
          <Button
            type="button"
            variant="ghost"
            className="min-h-8 px-2.5"
            onClick={restart}
            disabled={mutation.isPending}
          >
            <RotateCcw aria-hidden="true" className="size-4" />
            New conversation
          </Button>
        ) : null}
      </div>

      {turns.length > 0 ? (
        <div className="space-y-3" aria-label="Conversation">
          {turns.map((turn, index) => (
            <Turn key={index} turn={turn} />
          ))}
        </div>
      ) : null}

      {pending ? (
        <ApprovalPrompt
          agentId={agent.id}
          runId={pending.runId}
          plan={pending.plan}
          onApproved={(output) => {
            answered(
              pending.input,
              output,
              pending.continuing,
              pending.conversationId,
            );
            setPending(null);
          }}
          onRejected={() => {
            setPending(null);
            setRejected(true);
          }}
        />
      ) : null}

      {turns.length > 0 && !replying && !pending ? (
        <Button
          type="button"
          variant="ghost"
          className="min-h-8 px-2.5"
          onClick={() => setForceReply(true)}
        >
          Continue this conversation
        </Button>
      ) : null}

      <Textarea
        id={fieldId}
        rows={replying ? 3 : 4}
        value={prompt}
        disabled={!active}
        placeholder={
          replying ? "Reply to the agent." : "Ask the agent something."
        }
        aria-label={replying ? "Reply to the agent" : "Ask the agent something"}
        aria-invalid={inputError ? true : undefined}
        aria-describedby={`${fieldId}-hint`}
        onChange={(event) => setPrompt(event.target.value)}
      />
      <FieldError id={`${fieldId}-error`}>{inputError}</FieldError>
      {openIn3d ? (
        <div className="space-y-1">
          <label className="flex w-fit items-center gap-2 text-sm">
            <input
              type="checkbox"
              role="switch"
              checked={openIn3d.enabled}
              onChange={(event) => openIn3d.onChange(event.target.checked)}
              aria-describedby={`${fieldId}-3d`}
              className="size-4 accent-[var(--color-accent)]"
            />
            Open in 3D
          </label>
          <Hint id={`${fieldId}-3d`}>
            {!openIn3d.available
              ? openIn3d.enabled
                ? "3D is not available in this browser, so the run stays on this page."
                : "3D is not available in this browser."
              : "On send, go to the 3D office and run it there."}
          </Hint>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          variant="secondary"
          disabled={!active || mutation.isPending || pending !== null}
        >
          <Play aria-hidden="true" className="size-4" />
          {mutation.isPending
            ? "Running…"
            : replying
              ? "Send reply"
              : "Run agent"}
        </Button>
        {mutation.isPending ? <ElapsedTimer /> : null}
        <Hint id={`${fieldId}-hint`}>
          {!active
            ? "Only active agents can run."
            : agent.requiresApproval
              ? "This agent plans first; nothing runs until you approve the plan."
              : "The API holds the request until the run settles."}
        </Hint>
      </div>
      <div role="status" aria-live="polite" className="space-y-1">
        {rejected ? (
          <p className="text-muted">Plan rejected. Nothing was executed.</p>
        ) : null}
        {mutation.isError ? (
          <p className="text-accent">{runErrorMessage(mutation.error)}</p>
        ) : null}
      </div>
    </form>
  );
}
