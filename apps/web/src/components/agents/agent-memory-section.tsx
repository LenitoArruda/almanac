import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { useAgentMemory } from "@/hooks/agents";
import type { Agent } from "@/lib/api/types";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const LONG_TERM_TOOLS = ["memory.save", "memory.forget", "memory.recall"];

/** Read-only view of the long-term facts an agent saved with its memory tools (spec 012). */
export function AgentMemorySection({ agent }: { agent: Agent }) {
  const { data, isPending, isError, refetch, isFetching } = useAgentMemory(
    agent.id,
  );
  const memoryEnabled = LONG_TERM_TOOLS.some((id) => agent.tools.includes(id));

  return (
    <section aria-labelledby="memory-heading" className="space-y-3">
      <div className="flex items-center gap-3">
        <h2 id="memory-heading" className="text-xl">
          Memory
        </h2>
        {data ? (
          <span className="rounded-sm bg-line/60 px-1.5 py-0.5 font-mono text-xs text-muted">
            {data.length}
          </span>
        ) : null}
        <Button
          variant="ghost"
          className="ml-auto min-h-8 px-2.5"
          onClick={() => void refetch()}
          disabled={isFetching}
        >
          <RefreshCw
            aria-hidden="true"
            className={cn("size-4", isFetching && "animate-spin")}
          />
          Refresh
        </Button>
      </div>
      <Hint>
        Long-term facts this agent saved with its memory tools. Read-only here.
      </Hint>

      {isPending ? (
        <div role="status" aria-label="Loading memory" className="space-y-2">
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      ) : isError ? (
        <p role="alert" className="text-accent">
          Memory could not be loaded. Try Refresh.
        </p>
      ) : (
        <>
          {data.length === 0 ? (
            <p className="rounded-md border border-line bg-surface px-4 py-6 text-muted">
              Nothing saved yet. Enable memory.save in Edit agent and use Loop
              mode, then ask the agent to remember something.
            </p>
          ) : (
            <ul className="border-b border-line">
              {data.map((fact) => (
                <li
                  key={fact.key}
                  className="space-y-1 border-t border-line py-3"
                >
                  <p className="font-mono text-sm font-medium break-all">
                    {fact.key}
                  </p>
                  <p className="text-sm break-words whitespace-pre-wrap">
                    {fact.value}
                  </p>
                  <p className="text-xs text-muted">
                    Updated {formatDateTime(fact.updatedAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {data.length > 0 && !memoryEnabled ? (
            <Hint>
              Memory tools are not enabled for this agent, so these facts are
              not used in its runs.
            </Hint>
          ) : null}
          {memoryEnabled && agent.executionMode !== "loop" ? (
            <Hint>
              Tools, including memory, are only used in Loop mode. This agent
              runs as Single shot.
            </Hint>
          ) : null}
        </>
      )}
    </section>
  );
}
