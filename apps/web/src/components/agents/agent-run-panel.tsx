import { Play } from "lucide-react";
import { useId, useState } from "react";
import { Markdown } from "@/components/ui/markdown";
import { Button } from "@/components/ui/button";
import { FieldError, Hint, Label, Textarea } from "@/components/ui/field";
import { useRunAgent } from "@/hooks/agents";
import { ApiError } from "@/lib/api/client";
import type { Agent } from "@/lib/api/types";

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

export function AgentRunPanel({ agent }: { agent: Agent }) {
  const [prompt, setPrompt] = useState("");
  const [inputError, setInputError] = useState<string | undefined>();
  const mutation = useRunAgent(agent.id);
  const fieldId = useId();
  const active = agent.status === "active";

  function submit() {
    if (mutation.isPending || !active) return;
    if (!prompt.trim()) {
      setInputError("Enter something to ask the agent.");
      return;
    }
    setInputError(undefined);
    const input = prompt;
    setPrompt("");
    mutation.mutate(input);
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
      <Label htmlFor={fieldId} className="font-mono text-sm">
        Run
      </Label>
      <Textarea
        id={fieldId}
        rows={4}
        value={prompt}
        disabled={!active}
        placeholder="Ask the agent something."
        aria-label="Ask the agent something"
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
          {mutation.isPending ? "Running…" : "Run agent"}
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
        {mutation.isSuccess ? (
          <>
            <p className="text-sm font-medium">Output</p>
            <div
              className="max-h-96 overflow-auto rounded-md border border-line bg-paper p-3 text-sm"
              tabIndex={0}
            >
              <Markdown>{mutation.data.output || "(empty response)"}</Markdown>
            </div>
          </>
        ) : null}
      </div>
    </form>
  );
}
