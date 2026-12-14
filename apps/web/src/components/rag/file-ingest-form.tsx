import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Hint, Label } from "@/components/ui/field";
import { useIngestFile } from "@/hooks/rag";
import { formatBytes } from "@/lib/format";
import {
  RAG_ACCEPT,
  RAG_MAX_FILES,
  fileProblem,
  ragErrorMessage,
} from "@/lib/rag";

type Item = {
  name: string;
  size: number;
  status: "queued" | "uploading" | "ingested" | "rejected" | "failed";
  detail?: string;
};

const STATUS_LABEL: Record<Item["status"], string> = {
  queued: "Waiting",
  uploading: "Uploading…",
  ingested: "Ingested",
  rejected: "Rejected",
  failed: "Failed",
};

export function FileIngestForm() {
  const [files, setFiles] = useState<File[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [inputKey, setInputKey] = useState(0);
  const mutation = useIngestFile();
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const hintId = useId();

  const patch = (index: number, update: Partial<Item>) =>
    setItems((current) =>
      current.map((item, i) => (i === index ? { ...item, ...update } : item)),
    );

  function select(event: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    setNotice(
      picked.length > RAG_MAX_FILES
        ? `Select at most ${RAG_MAX_FILES} files at a time. Only the first ${RAG_MAX_FILES} were kept.`
        : null,
    );
    setFiles(picked.slice(0, RAG_MAX_FILES));
    setItems([]);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (running || files.length === 0) return;
    const batch = files;
    setRunning(true);
    setNotice(null);
    setItems(
      batch.map((file) => ({
        name: file.name,
        size: file.size,
        status: "queued",
      })),
    );

    let ingested = 0;
    for (const [index, file] of batch.entries()) {
      const problem = fileProblem(file);
      if (problem) {
        patch(index, { status: "rejected", detail: problem });
        continue;
      }
      patch(index, { status: "uploading" });
      try {
        const { results } = await mutation.mutateAsync(file);
        const result = results[0];
        if (result?.status === "ingested") {
          ingested += 1;
          patch(index, {
            status: "ingested",
            detail: `${result.document.chunks} ${result.document.chunks === 1 ? "chunk" : "chunks"}`,
          });
        } else {
          patch(index, {
            status: result?.status ?? "failed",
            detail: result?.reason ?? "The file could not be ingested.",
          });
        }
      } catch (failure) {
        patch(index, { status: "failed", detail: ragErrorMessage(failure) });
      }
    }

    setRunning(false);
    setFiles([]);
    setInputKey((key) => key + 1);
    setNotice(
      `Finished: ${ingested} of ${batch.length} ${batch.length === 1 ? "file" : "files"} ingested.`,
    );
  }

  return (
    <form
      onSubmit={(event) => void submit(event)}
      aria-label="Ingest files"
      className="space-y-4"
    >
      <h2 className="text-2xl">Upload files</h2>
      <div className="space-y-1.5">
        <Label htmlFor={inputId}>Files</Label>
        <input
          key={inputKey}
          ref={inputRef}
          id={inputId}
          type="file"
          multiple
          accept={RAG_ACCEPT}
          disabled={running}
          aria-describedby={hintId}
          onChange={select}
          className="block w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink file:mr-3 file:rounded file:border file:border-line file:bg-surface file:px-2 file:py-1 file:text-sm disabled:opacity-60"
        />
        <Hint id={hintId}>
          .md, .txt, .pdf, .doc and .docx. Up to {RAG_MAX_FILES} files, 10 MB
          each.
        </Hint>
      </div>

      <Button
        type="submit"
        variant="primary"
        disabled={running || files.length === 0}
      >
        {running
          ? "Ingesting…"
          : files.length > 1
            ? `Ingest ${files.length} files`
            : "Ingest file"}
      </Button>

      <div role="status" aria-live="polite" className="space-y-2">
        {notice ? <p className="text-sm text-muted">{notice}</p> : null}
        {items.length > 0 ? (
          <ul aria-label="File results" className="border-b border-line">
            {items.map((item, index) => (
              <li
                key={`${index}-${item.name}`}
                className="flex flex-wrap items-baseline justify-between gap-x-4 border-t border-line py-2 text-sm"
              >
                <span className="min-w-0 break-words">
                  {item.name}{" "}
                  <span className="text-muted">({formatBytes(item.size)})</span>
                </span>
                <span
                  className={
                    item.status === "rejected" || item.status === "failed"
                      ? "text-accent"
                      : "text-muted"
                  }
                >
                  {STATUS_LABEL[item.status]}
                  {item.detail ? ` — ${item.detail}` : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </form>
  );
}
