import { Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { ConnectionIndicator } from "@/components/live/connection-indicator";
import { LiveAgentRow } from "@/components/live/live-agent-row";
import { ErrorState } from "@/components/layout/states";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useLiveAgents } from "@/hooks/live-agents";
import { phaseOf } from "@/lib/live-labels";
import type { AgentRow } from "@/lib/live-agents";

/** Tells a screen reader when an agent starts, waits, or ends a run; not every step (CA17). */
function useAnnouncement(rows: AgentRow[], ready: boolean): string {
  const [message, setMessage] = useState("");
  const phases = useRef<Map<string, string> | null>(null);

  useEffect(() => {
    if (!ready) return;
    const next = new Map(
      rows.map((row) => [row.agent.id, phaseOf(row.run)] as const),
    );
    const previous = phases.current;
    phases.current = next;
    // The first state is read on the page, not announced.
    if (!previous) return;
    const changes = rows
      .filter((row) => {
        const before = previous.get(row.agent.id);
        return before !== undefined && before !== next.get(row.agent.id);
      })
      .map((row) => `${row.agent.name}: ${next.get(row.agent.id)}`);
    if (changes.length > 0) {
      setMessage(changes.join(". "));
    }
  }, [rows, ready]);

  return message;
}

export function LiveAgentsPage() {
  const { rows, status, connection, retry, reconnect } = useLiveAgents();
  const announcement = useAnnouncement(rows, status === "ready");

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl">Live agents</h1>
          <p className="mt-1 text-muted">
            What each agent is doing right now, whoever started it.
          </p>
        </div>
        <ConnectionIndicator status={connection} onRetry={reconnect} />
      </header>

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {status === "loading" ? (
        <div role="status" aria-label="Loading agents" className="space-y-5">
          {[0, 1, 2].map((n) => (
            <div key={n} className="space-y-2 border-t border-line pt-4">
              <Skeleton className="h-6 w-1/3" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ))}
        </div>
      ) : status === "error" ? (
        <ErrorState
          title="Live agents could not be loaded"
          message="Check that the API is running, then try again."
          onRetry={retry}
        />
      ) : rows.length === 0 ? (
        <section className="space-y-3 border-y border-line py-10">
          <h2 className="text-2xl">No agents yet</h2>
          <p className="max-w-prose text-muted">
            Create an agent and it shows up here, live, as soon as it runs.
          </p>
          <Button asChild variant="primary">
            <Link to="/agents/new">
              <Plus aria-hidden="true" className="size-4" />
              New agent
            </Link>
          </Button>
        </section>
      ) : (
        <>
          {connection === "reconnecting" || connection === "disconnected" ? (
            <p className="text-sm text-muted">
              The connection was lost. Showing the last known state; it
              refreshes when the connection returns.
            </p>
          ) : null}
          <ul aria-label="Agents" className="border-b border-line">
            {rows.map((row) => (
              <LiveAgentRow key={row.agent.id} row={row} />
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
