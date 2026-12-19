import { Check, Copy } from "lucide-react";
import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FieldError, Hint, Input, Label } from "@/components/ui/field";
import { useCreateApiKey } from "@/hooks/api-keys";
import type { CreatedApiKey } from "@/lib/api/types";
import {
  API_KEY_NAME_MAX,
  apiKeyErrorMessage,
  expiryFromDate,
} from "@/lib/api-keys";

/** The only place the full key is ever shown. It lives in this component's state only. */
function NewKeyNotice({
  created,
  onDismiss,
}: {
  created: CreatedApiKey;
  onDismiss: () => void;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(created.key);
      setCopied(true);
    } catch {
      toast.error("Could not copy the key. Select it and copy it manually.");
    }
  }

  return (
    <section
      aria-label="New API key"
      className="space-y-3 border-y border-line py-4"
    >
      <h3 className="text-xl">Copy “{created.name}” now</h3>
      <p className="text-sm">
        <strong>This key will not be shown again.</strong> Store it somewhere
        safe: anyone who has it acts as your account. If you lose it, revoke it
        and create another.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <code
          data-testid="new-api-key"
          className="min-w-0 flex-1 rounded-md border border-line bg-surface px-3 py-2 font-mono text-sm break-all select-all"
        >
          {created.key}
        </code>
        <Button variant="secondary" onClick={() => void copy()}>
          {copied ? (
            <Check aria-hidden="true" className="size-4" />
          ) : (
            <Copy aria-hidden="true" className="size-4" />
          )}
          {copied ? "Copied" : "Copy key"}
        </Button>
      </div>
      <Button variant="secondary" onClick={onDismiss}>
        I have saved it
      </Button>
    </section>
  );
}

export function CreateApiKeyForm() {
  const [name, setName] = useState("");
  const [expires, setExpires] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedApiKey | null>(null);
  const mutation = useCreateApiKey();
  const nameId = useId();
  const expiresId = useId();
  const hintId = useId();
  const errorId = useId();

  const blocked = name.trim() === "" || mutation.isPending;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (blocked) return;
    setError(null);
    const expiresAt = expiryFromDate(expires);
    mutation.mutate(
      { name: name.trim(), ...(expiresAt ? { expiresAt } : {}) },
      {
        onSuccess: (key) => {
          setName("");
          setExpires("");
          setCreated(key);
        },
        onError: (failure) => setError(apiKeyErrorMessage(failure)),
      },
    );
  }

  return (
    <div className="space-y-4">
      <form
        onSubmit={submit}
        aria-label="Create API key"
        className="space-y-4"
        noValidate
      >
        <h2 className="text-2xl">Create a key</h2>
        <div className="space-y-1.5">
          <Label htmlFor={nameId}>Name</Label>
          <Input
            id={nameId}
            value={name}
            maxLength={API_KEY_NAME_MAX}
            placeholder="e.g. Claude Desktop MCP"
            disabled={mutation.isPending}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${hintId} ${errorId}` : hintId}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
          />
          <Hint id={hintId}>
            Up to {API_KEY_NAME_MAX} characters; unique among your active keys.
          </Hint>
          <FieldError id={errorId}>{error ?? undefined}</FieldError>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={expiresId}>Expires on (optional, UTC)</Label>
          <Input
            id={expiresId}
            type="date"
            value={expires}
            disabled={mutation.isPending}
            onChange={(event) => {
              setExpires(event.target.value);
              setError(null);
            }}
          />
          <Hint>Without a date, the key works until you revoke it.</Hint>
        </div>
        <Button type="submit" variant="primary" disabled={blocked}>
          {mutation.isPending ? "Creating…" : "Create key"}
        </Button>
      </form>
      {created ? (
        <NewKeyNotice created={created} onDismiss={() => setCreated(null)} />
      ) : null}
    </div>
  );
}
