import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError, Hint, Label, Textarea } from "@/components/ui/field";
import { useWebhookTest } from "@/hooks/agents";
import { ApiError } from "@/lib/api/client";
import { parseJsonInput } from "@/lib/json";
import { describeLimitError } from "@/lib/run-limits";

const DEFAULT_PAYLOAD = '{\n  "event": "test"\n}';

type Outcome = { tone: "ok" | "error"; message: string } | null;

export function WebhookTester({ token }: { token: string }) {
  const [text, setText] = useState(DEFAULT_PAYLOAD);
  const [jsonError, setJsonError] = useState<string | undefined>();
  const [outcome, setOutcome] = useState<Outcome>(null);
  const mutation = useWebhookTest();
  const fieldId = useId();
  const errorId = `${fieldId}-error`;
  const hintId = `${fieldId}-hint`;

  function submit() {
    if (mutation.isPending) return;
    const parsed = parseJsonInput(text);
    if (!parsed.ok) {
      setJsonError(parsed.message);
      setOutcome(null);
      return;
    }
    setJsonError(undefined);
    setOutcome(null);
    mutation.mutate(
      { token, payload: parsed.value },
      {
        onSuccess: () =>
          setOutcome({
            tone: "ok",
            message:
              "Test webhook accepted (202). The agent runs asynchronously, so no result is returned here.",
          }),
        onError: (error) => {
          if (error instanceof ApiError && error.status === 404) {
            setOutcome({
              tone: "error",
              message:
                "Test webhook failed: this webhook is no longer active. Review the agent’s trigger settings.",
            });
          } else {
            setOutcome({
              tone: "error",
              message: `Test webhook failed: ${
                describeLimitError(error) ??
                (error instanceof ApiError
                  ? error.message
                  : "Unexpected error.")
              }`,
            });
          }
        },
      },
    );
  }

  return (
    <form
      className="space-y-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <div className="space-y-1.5">
        <Label htmlFor={fieldId}>Test payload (JSON)</Label>
        <Textarea
          id={fieldId}
          value={text}
          spellCheck={false}
          rows={5}
          className="font-mono text-sm"
          aria-invalid={jsonError ? true : undefined}
          aria-describedby={jsonError ? `${errorId} ${hintId}` : hintId}
          onChange={(event) => setText(event.target.value)}
        />
        <Hint id={hintId}>
          Sent as the request body to this agent’s webhook.
        </Hint>
        <FieldError id={errorId}>{jsonError}</FieldError>
      </div>
      <Button type="submit" variant="secondary" disabled={mutation.isPending}>
        {mutation.isPending ? "Sending…" : "Test webhook"}
      </Button>
      <div role="status" aria-live="polite">
        {outcome ? (
          <p className={outcome.tone === "ok" ? "text-ink" : "text-accent"}>
            {outcome.message}
          </p>
        ) : null}
      </div>
    </form>
  );
}
