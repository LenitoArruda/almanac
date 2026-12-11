import { RefreshCw } from "lucide-react";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/ui/markdown";
import { Skeleton } from "@/components/ui/skeleton";
import { useAgentRuns } from "@/hooks/agents";
import type { AgentRun, RunState, RunTransition } from "@/lib/api/types";
import { formatDateTime, formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

const SOURCE: Record<AgentRun["source"], { label: string; tone: BadgeTone }> = {
  manual: { label: "Manual", tone: "neutral" },
  webhook: { label: "Webhook", tone: "warn" },
  cron: { label: "Schedule", tone: "info" },
  agent: { label: "Agent", tone: "neutral" },
};

const STATE: Record<RunState, { label: string; tone: BadgeTone }> = {
  perceiving: { label: "Perceiving", tone: "info" },
  reasoning: { label: "Reasoning", tone: "info" },
  acting: { label: "Acting", tone: "info" },
  observing: { label: "Observing", tone: "info" },
  iterating: { label: "Iterating", tone: "info" },
  achieved: { label: "Achieved", tone: "ok" },
  exhausted: { label: "Exhausted", tone: "warn" },
  failed: { label: "Failed", tone: "fail" },
};

function formatArgs(args: unknown): string {
  return typeof args === "string" ? args : JSON.stringify(args);
}

function Timeline({ transitions }: { transitions: RunTransition[] }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer font-mono text-xs text-muted">
        Timeline · {transitions.length}{" "}
        {transitions.length === 1 ? "transition" : "transitions"}
      </summary>
      <ol className="mt-2 space-y-1.5 border-l border-line pl-3">
        {transitions.map((t, index) => (
          <li key={index} className="space-y-0.5">
            <p className="flex flex-wrap items-center gap-x-2 text-xs">
              <span className="font-mono text-muted">
                {t.iteration ? `#${t.iteration}` : "–"}
              </span>
              <span>
                {t.from ? `${STATE[t.from].label} → ` : "Start → "}
                <strong>{STATE[t.to].label}</strong>
              </span>
              <span className="text-muted">{t.reason}</span>
            </p>
            {t.action ? (
              <p className="font-mono text-xs break-words">
                Action: {t.action.tool}({formatArgs(t.action.args)})
              </p>
            ) : null}
            {t.observation ? (
              <p className="font-mono text-xs break-words whitespace-pre-wrap">
                Observation: {t.observation}
              </p>
            ) : null}
          </li>
        ))}
      </ol>
    </details>
  );
}

function Dot({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("size-1.5 rounded-full bg-current", className)}
    />
  );
}

function Column({
  label,
  tone,
  children,
}: {
  label: string;
  tone?: "fail";
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1">
      <p
        className={cn(
          "font-mono text-[0.6875rem] tracking-wide text-muted",
          tone === "fail" && "text-tag-fail",
        )}
      >
        {label}
      </p>
      <div
        tabIndex={0}
        className="max-h-96 overflow-auto rounded-md border border-line bg-paper/40 p-3 text-sm break-words focus-visible:rounded-sm"
      >
        {children}
      </div>
    </div>
  );
}

function RunItem({ run }: { run: AgentRun }) {
  const failed = run.status === "failed";
  const running = run.status === "running";
  const state = run.state ? STATE[run.state] : null;
  const source = SOURCE[run.source];
  return (
    <li className="space-y-2 border-t border-line px-4 py-3 first:border-t-0">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge tone={running ? "info" : failed ? "fail" : "ok"}>
          <Dot />
          {running ? "Running" : failed ? "Failed" : "Succeeded"}
        </Badge>
        <Badge tone={source.tone}>
          {source.label}
          {run.source === "agent" && run.originAgentName
            ? ` · ${run.originAgentName}`
            : null}
        </Badge>
        {state ? (
          <Badge tone={state.tone} title="Loop state">
            State: {state.label}
          </Badge>
        ) : null}
        {run.iterations ? (
          <span className="font-mono text-xs text-muted">
            {run.iterations} {run.iterations === 1 ? "iteration" : "iterations"}
          </span>
        ) : null}
        <span className="font-mono text-xs text-muted">
          {formatDuration(run.durationMs)}
        </span>
        <time dateTime={run.createdAt} className="ml-auto text-xs text-muted">
          {formatDateTime(run.createdAt)}
        </time>
      </div>
      <div className="grid gap-x-8 gap-y-2 md:grid-cols-2">
        <Column label="INPUT">
          <Markdown>{run.input}</Markdown>
        </Column>
        {running ? (
          <Column label="OUTPUT">
            <span className="text-muted">In progress…</span>
          </Column>
        ) : failed ? (
          <Column label="ERROR" tone="fail">
            <span className="text-tag-fail whitespace-pre-wrap">
              {run.error ?? "The run failed."}
            </span>
          </Column>
        ) : (
          <Column label="OUTPUT">
            <Markdown>{run.output || "(empty response)"}</Markdown>
          </Column>
        )}
      </div>
      {run.transitions.length > 0 ? (
        <Timeline transitions={run.transitions} />
      ) : null}
    </li>
  );
}

export function RunHistory({ agentId }: { agentId: string }) {
  const { data, isPending, isError, refetch, isFetching } =
    useAgentRuns(agentId);

  return (
    <section aria-labelledby="history-heading" className="space-y-3">
      <div className="flex items-center gap-3">
        <h2 id="history-heading" className="text-xl">
          Run history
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

      {isPending ? (
        <div
          role="status"
          aria-label="Loading run history"
          className="space-y-3"
        >
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-4/5" />
        </div>
      ) : isError ? (
        <p role="alert" className="text-accent">
          Run history could not be loaded. Try Refresh.
        </p>
      ) : data.length === 0 ? (
        <p className="rounded-md border border-line bg-surface px-4 py-6 text-muted">
          No runs yet. Manual runs, webhook calls and scheduled runs appear
          here.
        </p>
      ) : (
        <>
          <ul className="overflow-hidden rounded-md border border-line bg-surface">
            {data.map((run) => (
              <RunItem key={run.id} run={run} />
            ))}
          </ul>
          <p className="text-xs text-muted">
            Showing {data.length} most recent{" "}
            {data.length === 1 ? "run" : "runs"}.
          </p>
        </>
      )}
    </section>
  );
}
