import { Play, RotateCcw } from "lucide-react";
import { useId, useState } from "react";
import { Markdown } from "@/components/ui/markdown";
import { Button } from "@/components/ui/button";
import { FieldError, Hint, Label, Textarea } from "@/components/ui/field";
import { useRunAgent } from "@/hooks/agents";
import { ApiError } from "@/lib/api/client";
import type { Agent, ConversationTurn } from "@/lib/api/types";

function runErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409)
      return "Only active agents can run. Set the status to Active in Edit agent.";
    if (error.status === 502)
      return "The agent run failed. Check the model settings and the API provider key, then try again.";
    return error.message;
  }
  return "Unexpected error.";
}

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

export function AgentRunPanel({ agent }: { agent: Agent }) {
  const [prompt, setPrompt] = useState("");
  const [inputError, setInputError] = useState<string | undefined>();
  // The conversation lives in the browser; each run sends the earlier turns.
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const mutation = useRunAgent(agent.id);
  const fieldId = useId();
  const active = agent.status === "active";
  const replying = turns.length > 0;

  function submit() {
    if (mutation.isPending || !active) return;
    if (!prompt.trim()) {
      setInputError(
        replying
          ? "Enter your reply to the agent."
          : "Enter something to ask the agent.",
      );
      return;
    }
    setInputError(undefined);
    const input = prompt;
    const history = turns.slice(-MAX_HISTORY_TURNS);
    setPrompt("");
    mutation.mutate(
      { input, history },
      {
        onSuccess: (data) =>
          setTurns((current) => [
            ...current,
            { role: "user", content: input },
            { role: "assistant", content: data.output },
          ]),
      },
    );
  }

  function restart() {
    setTurns([]);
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

      {replying ? (
        <div className="space-y-3" aria-label="Conversation">
          {turns.map((turn, index) => (
            <Turn key={index} turn={turn} />
          ))}
        </div>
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
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          variant="secondary"
          disabled={!active || mutation.isPending}
        >
          <Play aria-hidden="true" className="size-4" />
          {mutation.isPending
            ? "Running…"
            : replying
              ? "Send reply"
              : "Run agent"}
        </Button>
        <Hint id={`${fieldId}-hint`}>
          {active
            ? "The API holds the request until the run settles."
            : "Only active agents can run."}
        </Hint>
      </div>
      <div role="status" aria-live="polite" className="space-y-1">
        {mutation.isError ? (
          <p className="text-accent">{runErrorMessage(mutation.error)}</p>
        ) : null}
      </div>
    </form>
  );
}
