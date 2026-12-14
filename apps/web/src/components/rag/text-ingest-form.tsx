import { useId, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  FieldError,
  Hint,
  Input,
  Label,
  Textarea,
} from "@/components/ui/field";
import { useIngestText } from "@/hooks/rag";
import { RAG_MAX_TEXT_CHARS, ragErrorMessage } from "@/lib/rag";

export function TextIngestForm() {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const mutation = useIngestText();
  const titleId = useId();
  const textId = useId();
  const hintId = useId();
  const errorId = useId();

  const trimmed = text.trim();
  const tooLong = text.length > RAG_MAX_TEXT_CHARS;
  const blocked = trimmed === "" || tooLong || mutation.isPending;
  const problem = tooLong
    ? `Text must have at most ${RAG_MAX_TEXT_CHARS.toLocaleString("en-US")} characters.`
    : error;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (blocked) return;
    setError(null);
    mutation.mutate(
      { title: title.trim() || undefined, text },
      {
        onSuccess: (document) => {
          setTitle("");
          setText("");
          toast.success(`Ingested “${document.name}”`);
        },
        onError: (failure) => setError(ragErrorMessage(failure)),
      },
    );
  }

  return (
    <form
      onSubmit={submit}
      aria-label="Ingest text"
      className="space-y-4"
      noValidate
    >
      <h2 className="text-2xl">Write a text</h2>
      <div className="space-y-1.5">
        <Label htmlFor={titleId}>Title (optional)</Label>
        <Input
          id={titleId}
          value={title}
          maxLength={200}
          placeholder="Defaults to the current date and time"
          disabled={mutation.isPending}
          onChange={(event) => setTitle(event.target.value)}
        />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={textId}>Text</Label>
        <Textarea
          id={textId}
          value={text}
          rows={8}
          disabled={mutation.isPending}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${hintId} ${errorId}` : hintId}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
          }}
        />
        <Hint id={hintId}>
          {text.length.toLocaleString("en-US")} /{" "}
          {RAG_MAX_TEXT_CHARS.toLocaleString("en-US")} characters
        </Hint>
        <FieldError id={errorId}>{problem ?? undefined}</FieldError>
      </div>
      <Button type="submit" variant="primary" disabled={blocked}>
        {mutation.isPending ? "Ingesting…" : "Ingest text"}
      </Button>
    </form>
  );
}
