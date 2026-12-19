import { useCallback, useEffect, useState } from "react";
import {
  deleteMemory,
  listAudit,
  listMemories,
  updateMemory,
  type AuditEntry,
  type PersonalAiMemory,
} from "@/lib/api/personal-ai";
import { ApiError } from "@/lib/api/client";

const dateFormat = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
});

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateFormat.format(date);
}

function errorText(error: unknown): string {
  return error instanceof ApiError ? error.message : "Something went wrong.";
}

type Load<T> =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; items: T[] };

function useLoad<T>(fetcher: () => Promise<T[]>) {
  const [result, setResult] = useState<Load<T>>({ state: "loading" });
  const load = useCallback(() => {
    fetcher().then(
      (items) => setResult({ state: "ready", items }),
      (error: unknown) =>
        setResult({ state: "error", message: errorText(error) }),
    );
  }, [fetcher]);
  useEffect(() => {
    load();
  }, [load]);
  const reload = () => {
    setResult({ state: "loading" });
    load();
  };
  return [result, setResult, reload] as const;
}

type Tab = "memories" | "audit";

export function SidePanel({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<Tab>("memories");
  return (
    <aside className="pai-panel" aria-label="Memory and activity">
      <div className="pai-panel-head">
        <div className="pai-tabs" role="tablist" aria-label="Panel">
          {(["memories", "audit"] as const).map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className="pai-tab"
              onClick={() => setTab(id)}
            >
              {id === "memories" ? "Memories" : "Activity log"}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="pai-chip"
          onClick={onClose}
          aria-label="Close panel"
        >
          Close
        </button>
      </div>
      <div className="pai-panel-body" role="tabpanel">
        {tab === "memories" ? <MemoriesTab /> : <AuditTab />}
      </div>
    </aside>
  );
}

function MemoriesTab() {
  const [result, setResult, reload] = useLoad<PersonalAiMemory>(listMemories);
  if (result.state === "loading")
    return <p className="pai-note">Loading memories…</p>;
  if (result.state === "error")
    return (
      <div role="alert">
        <p className="pai-note">{result.message}</p>
        <button type="button" className="pai-chip" onClick={reload}>
          Try again
        </button>
      </div>
    );
  if (result.items.length === 0)
    return (
      <p className="pai-note">
        Nothing remembered yet. As we talk, what I learn about you shows up
        here.
      </p>
    );
  const replace = (memory: PersonalAiMemory) =>
    setResult({
      state: "ready",
      items: result.items.map((m) => (m.id === memory.id ? memory : m)),
    });
  const remove = (id: string) =>
    setResult({
      state: "ready",
      items: result.items.filter((m) => m.id !== id),
    });
  return (
    <ul className="pai-list">
      {result.items.map((memory) => (
        <MemoryItem
          key={memory.id}
          memory={memory}
          onSaved={replace}
          onDeleted={remove}
        />
      ))}
    </ul>
  );
}

function MemoryItem({
  memory,
  onSaved,
  onDeleted,
}: {
  memory: PersonalAiMemory;
  onSaved: (memory: PersonalAiMemory) => void;
  onDeleted: (id: string) => void;
}) {
  const [mode, setMode] = useState<"view" | "edit" | "confirm">("view");
  const [draft, setDraft] = useState(memory.content);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="pai-card">
      <div className="pai-card-meta">
        <span className="pai-badge">{memory.category}</span>
        <span>from {memory.origin}</span>
        <span>{formatDate(memory.updatedAt)}</span>
      </div>
      {mode === "edit" ? (
        <>
          <textarea
            className="pai-input pai-input-box"
            aria-label="Memory text"
            value={draft}
            rows={3}
            onChange={(event) => setDraft(event.target.value)}
          />
          <div className="pai-card-actions">
            <button
              type="button"
              className="pai-chip pai-chip-amber"
              disabled={busy || draft.trim() === ""}
              onClick={() =>
                void run(async () => {
                  const saved = await updateMemory(memory.id, draft.trim());
                  onSaved(saved);
                  setMode("view");
                })
              }
            >
              Save
            </button>
            <button
              type="button"
              className="pai-chip"
              disabled={busy}
              onClick={() => {
                setDraft(memory.content);
                setMode("view");
              }}
            >
              Cancel
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="pai-card-text">{memory.content}</p>
          {mode === "confirm" ? (
            <div
              className="pai-card-actions"
              role="group"
              aria-label="Confirm delete"
            >
              <span className="pai-note">Delete this memory?</span>
              <button
                type="button"
                className="pai-chip pai-chip-danger"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await deleteMemory(memory.id);
                    onDeleted(memory.id);
                  })
                }
              >
                Yes, delete
              </button>
              <button
                type="button"
                className="pai-chip"
                disabled={busy}
                onClick={() => setMode("view")}
              >
                Keep
              </button>
            </div>
          ) : (
            <div className="pai-card-actions">
              <button
                type="button"
                className="pai-chip"
                onClick={() => setMode("edit")}
              >
                Edit
              </button>
              <button
                type="button"
                className="pai-chip"
                onClick={() => setMode("confirm")}
              >
                Delete
              </button>
            </div>
          )}
        </>
      )}
      {error && (
        <p className="pai-note pai-note-error" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}

function kindLabel(kind: string): string {
  const spaced = kind.replace(/[_.-]+/g, " ").trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function AuditTab() {
  const [result, , reload] = useLoad<AuditEntry>(listAudit);
  if (result.state === "loading")
    return <p className="pai-note">Loading activity…</p>;
  if (result.state === "error")
    return (
      <div role="alert">
        <p className="pai-note">{result.message}</p>
        <button type="button" className="pai-chip" onClick={reload}>
          Try again
        </button>
      </div>
    );
  if (result.items.length === 0)
    return <p className="pai-note">No activity recorded yet.</p>;
  return (
    <ul className="pai-list">
      {result.items.map((entry) => (
        <li key={entry.id} className="pai-card">
          <div className="pai-card-meta">
            <span>{formatDate(entry.createdAt)}</span>
            <span className="pai-badge">{kindLabel(entry.kind)}</span>
            <span className={`pai-badge pai-outcome-${entry.outcome}`}>
              {entry.outcome}
            </span>
          </div>
          <p className="pai-card-text">{entry.summary}</p>
        </li>
      ))}
    </ul>
  );
}
