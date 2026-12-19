import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { PromptSlot } from "@/components/office/agent-prompt-dock";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatElapsed } from "@/components/ui/elapsed-timer";
import { Skeleton } from "@/components/ui/skeleton";
import { agentKeys, useAgent, useAgentRuns } from "@/hooks/agents";
import { useNow } from "@/hooks/office";
import type { AgentRun, RunTransition } from "@/lib/api/types";
import { formatDuration } from "@/lib/format";
import { isTerminal, type AgentRow } from "@/lib/live-agents";
import {
  SOURCE_LABEL,
  STATE_LABEL,
  stateTone,
  stepText,
} from "@/lib/live-labels";
import { describeRunError, describeTokens } from "@/lib/run-limits";

/** Characters of the last result shown here; the Run history has the whole text. */
export const RESULT_EXCERPT = 400;
const TIMELINE_STEPS = 12;
/** Wait this long after a live change before reading the run history again. */
const REFRESH_DEBOUNCE_MS = 500;

const MODE_LABEL = {
  single_shot: "Single shot",
  loop: "Loop (perceive, reason, act)",
} as const;

export function excerpt(text: string, max = RESULT_EXCERPT): string {
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

function Timeline({ transitions }: { transitions: RunTransition[] }) {
  const shown = transitions.slice(-TIMELINE_STEPS);
  return (
    <ol
      aria-label="Run timeline"
      className="space-y-2 border-l border-line pl-3"
    >
      {shown.map((t, index) => (
        <li key={`${t.at}-${index}`} className="space-y-0.5 text-xs">
          <p>
            <span className="font-medium">{STATE_LABEL[t.to] ?? t.to}</span>
            {t.iteration ? (
              <span className="text-muted"> · step {t.iteration}</span>
            ) : null}
          </p>
          {t.reason ? <p className="text-muted">{t.reason}</p> : null}
          {t.action ? (
            <p className="font-mono break-words">
              Action: {t.action.tool}(
              {typeof t.action.args === "string"
                ? t.action.args
                : JSON.stringify(t.action.args)}
              )
            </p>
          ) : null}
          {t.observation ? (
            <p className="font-mono break-words whitespace-pre-wrap">
              Observation: {excerpt(t.observation, 240)}
            </p>
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function lastFinished(runs: AgentRun[]): AgentRun | null {
  return (
    runs
      .filter((r) => r.status !== "running" && r.status !== "awaiting_approval")
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null
  );
}

/**
 * Details of one agent, live (spec 027, CA6): what the telemetry knows right
 * now (state, step, iteration, origin, elapsed time) plus the agent's
 * configuration and the run record (objective, timeline, tokens, last result).
 * It is shared by the 3D scene and the list shown without WebGL.
 */
export function AgentDetailPanel({
  row,
  rows,
  onClose,
  promptHost = null,
}: {
  row: AgentRow;
  rows: readonly AgentRow[];
  onClose: () => void;
  /** Element holding this agent's run panel (spec 032); the list view has none. */
  promptHost?: HTMLElement | null;
}) {
  const { agent, run } = row;
  const config = useAgent(agent.id);
  const history = useAgentRuns(agent.id);
  const queryClient = useQueryClient();
  const active = run !== null && !isTerminal(run.state);
  const now = useNow(1000);
  const headingRef = useRef<HTMLHeadingElement>(null);

  // Read the run record again when the live state moves (debounced).
  const liveKey = run ? `${run.runId}:${run.seq}` : "none";
  const opened = useRef(true);
  useEffect(() => {
    // Opening already reads the record; only later changes need another read.
    if (opened.current) {
      opened.current = false;
      return;
    }
    const timer = setTimeout(
      () =>
        void queryClient.invalidateQueries({
          queryKey: agentKeys.runs(agent.id),
        }),
      REFRESH_DEBOUNCE_MS,
    );
    return () => clearTimeout(timer);
  }, [liveKey, agent.id, queryClient]);
  const metaSeen = useRef(agent.metaAt);
  useEffect(() => {
    if (metaSeen.current === agent.metaAt) return;
    metaSeen.current = agent.metaAt;
    void queryClient.invalidateQueries({
      queryKey: agentKeys.detail(agent.id),
    });
  }, [agent.metaAt, agent.id, queryClient]);

  // Moving to another agent: keep the keyboard where the panel is.
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, [agent.id]);

  const record =
    run && history.data
      ? (history.data.find((r) => r.id === run.runId) ?? null)
      : null;
  const result = history.data ? lastFinished(history.data) : null;
  const tokens = record ? describeTokens(record) : null;
  const origin =
    run?.source === "agent"
      ? (record?.originAgentName ??
        rows.find((r) => r.agent.id === run.originAgentId)?.agent.name ??
        "Another agent")
      : null;
  const elapsed = run
    ? active
      ? now - Date.parse(run.startedAt)
      : (record?.durationMs ??
        Date.parse(run.updatedAt) - Date.parse(run.startedAt))
    : null;
  const maxIterations = config.data?.maxIterations;

  return (
    <aside
      aria-label={`${agent.name} details`}
      className="flex max-h-full w-full flex-col gap-4 overflow-y-auto rounded-lg border border-line bg-surface/95 p-4 text-ink shadow-xl backdrop-blur-md"
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="text-xl break-words outline-none"
          >
            {agent.name}
          </h2>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge tone={agent.status === "active" ? "ok" : "neutral"}>
              {agent.status === "active" ? "Active" : "Inactive"}
            </Badge>
            <Badge tone={stateTone(run?.state ?? null)}>
              {run
                ? STATE_LABEL[run.state]
                : agent.status === "inactive"
                  ? "Asleep"
                  : "Idle"}
            </Badge>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close details"
          onClick={onClose}
        >
          <X aria-hidden="true" className="size-4" />
        </Button>
      </header>

      {promptHost ? (
        <section aria-label="Run this agent" className="space-y-2">
          <h3 className="text-sm font-medium">Run this agent</h3>
          <PromptSlot host={promptHost} />
        </section>
      ) : null}

      <section aria-label="Current run" className="space-y-3">
        {run ? (
          <>
            <p className="text-sm" data-testid="live-step">
              {stepText(run) || "No step reported yet."}
            </p>
            {run.observation ? (
              <p className="font-mono text-xs break-words text-muted">
                Observation: {excerpt(run.observation, 240)}
              </p>
            ) : null}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
              <Field label="Iteration">
                {run.iteration
                  ? `${run.iteration}${maxIterations ? ` of ${maxIterations}` : ""}`
                  : "–"}
              </Field>
              <Field label="Elapsed">
                {elapsed !== null ? formatElapsed(elapsed) : "–"}
              </Field>
              <Field label="Started by">
                {origin
                  ? `${SOURCE_LABEL.agent}: ${origin}`
                  : SOURCE_LABEL[run.source]}
              </Field>
              <Field label="Tokens">
                {tokens ? (
                  <span title={tokens.title}>{tokens.label}</span>
                ) : (
                  "–"
                )}
              </Field>
            </dl>
            {record?.objective ? (
              <div>
                <p className="text-xs text-muted">Objective</p>
                <p className="text-sm break-words">
                  {excerpt(record.objective, 300)}
                </p>
              </div>
            ) : null}
          </>
        ) : (
          <p className="text-sm text-muted">No runs yet.</p>
        )}
      </section>

      {run ? (
        <section aria-label="Timeline" className="space-y-2">
          <h3 className="text-sm font-medium">Timeline</h3>
          {history.isPending ? (
            <Skeleton className="h-12 w-full" />
          ) : record && record.transitions.length > 0 ? (
            <Timeline transitions={record.transitions} />
          ) : (
            <p className="text-xs text-muted">No transitions recorded yet.</p>
          )}
        </section>
      ) : null}

      <section aria-label="Last result" className="space-y-1.5">
        <h3 className="text-sm font-medium">Last result</h3>
        {history.isPending ? (
          <Skeleton className="h-10 w-full" />
        ) : history.isError ? (
          <p className="text-xs text-muted">
            The run history could not be loaded.
          </p>
        ) : result ? (
          <>
            <p className="text-xs text-muted">
              {result.status === "succeeded" ? "Succeeded" : result.status} ·{" "}
              {formatDuration(result.durationMs)}
            </p>
            <p className="text-sm break-words whitespace-pre-wrap">
              {result.output
                ? excerpt(result.output)
                : result.status === "failed" || result.status === "rejected"
                  ? describeRunError(result.error)
                  : "No output."}
            </p>
          </>
        ) : (
          <p className="text-xs text-muted">Nothing yet.</p>
        )}
        <Link
          to={`/agents/${agent.id}`}
          className="inline-block text-sm text-accent underline underline-offset-4"
        >
          Open {agent.name} and its run history
        </Link>
      </section>

      <section aria-label="Configuration" className="space-y-2">
        <h3 className="text-sm font-medium">Configuration</h3>
        {config.isPending ? (
          <Skeleton className="h-16 w-full" />
        ) : config.isError ? (
          <p className="text-xs text-muted">
            The configuration could not be loaded.
          </p>
        ) : (
          <>
            {config.data.description ? (
              <p className="text-sm break-words">{config.data.description}</p>
            ) : null}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
              <Field label="Model">{config.data.model}</Field>
              <Field label="Execution mode">
                {MODE_LABEL[config.data.executionMode]}
              </Field>
            </dl>
            <div>
              <p className="text-xs text-muted">Tools</p>
              {config.data.tools.length > 0 ? (
                <ul
                  aria-label="Enabled tools"
                  className="mt-1 flex flex-wrap gap-1"
                >
                  {config.data.tools.map((tool) => (
                    <li key={tool}>
                      <Badge className="font-mono">{tool}</Badge>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">None enabled.</p>
              )}
            </div>
          </>
        )}
      </section>
    </aside>
  );
}
