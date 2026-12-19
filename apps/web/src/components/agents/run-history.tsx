import { RefreshCw } from "lucide-react";
import { ApprovalPrompt } from "@/components/agents/approval-prompt";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/ui/markdown";
import { Skeleton } from "@/components/ui/skeleton";
import { useAgentRuns } from "@/hooks/agents";
import type { AgentRun, RunState, RunTransition } from "@/lib/api/types";
import { formatDateTime, formatDuration, needsReply } from "@/lib/format";
import { describeBlock } from "@/lib/guardrails";
import { describeRunError, describeTokens } from "@/lib/run-limits";
import { cn } from "@/lib/utils";

const SOURCE: Record<AgentRun["source"], { label: string; tone: BadgeTone }> = {
  manual: { label: "Manual", tone: "neutral" },
  webhook: { label: "Webhook", tone: "warn" },
  cron: { label: "Schedule", tone: "info" },
  agent: { label: "Agent", tone: "neutral" },
  chat: { label: "Chat", tone: "neutral" },
};

const STATE: Record<RunState, { label: string; tone: BadgeTone }> = {
  planning: { label: "Planning", tone: "info" },
  awaiting_approval: { label: "Awaiting approval", tone: "warn" },
  rejected: { label: "Rejected", tone: "neutral" },
  perceiving: { label: "Perceiving", tone: "info" },
  reasoning: { label: "Reasoning", tone: "info" },
  acting: { label: "Acting", tone: "info" },
  observing: { label: "Observing", tone: "info" },
  iterating: { label: "Iterating", tone: "info" },
  achieved: { label: "Achieved", tone: "ok" },
  exhausted: { label: "Exhausted", tone: "warn" },
  failed: { label: "Failed", tone: "fail" },
  blocked: { label: "Blocked", tone: "fail" },
};

function formatArgs(args: unknown): string {
  return typeof args === "string" ? args : JSON.stringify(args);
}

/** Milliseconds from the first transition to this one. */
function offsetMs(transitions: RunTransition[], index: number): number {
  const start = Date.parse(transitions[0]?.at ?? "");
  const at = Date.parse(transitions[index]?.at ?? "");
  return Number.isFinite(start) && Number.isFinite(at)
    ? Math.max(0, at - start)
    : 0;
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
              <span
                className="font-mono text-muted tabular-nums"
                title="Time since the run started"
              >
                +{formatDuration(offsetMs(transitions, index))}
              </span>
              <span>
                {t.from ? `${STATE[t.from].label} → ` : "Start → "}
                <strong>{STATE[t.to].label}</strong>
              </span>
              <span className="text-muted">{t.reason}</span>
              {t.truncated ? (
                <Badge
                  tone="warn"
                  title="The model reply was cut by the output token limit"
                >
                  Truncated
                </Badge>
              ) : null}
              {t.cache ? (
                <Badge
                  tone="info"
                  title={`Served from the ${t.cache === "redis" ? "in-memory (Redis)" : "storage (PostgreSQL)"} cache`}
                >
                  Cache · {t.cache === "redis" ? "memory" : "storage"}
                </Badge>
              ) : null}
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

/** Why a run was blocked: the stage and the category, never the content (spec 018). */
function BlockedColumn({ run }: { run: AgentRun }) {
  const block = describeBlock(run);
  return (
    <Column label="BLOCKED" tone="fail">
      <p className="text-tag-fail">
        {block.stage} · {block.category}
      </p>
      <p className="mt-1 text-muted">{block.explanation}</p>
    </Column>
  );
}

/** A run blocked at the input stage stored no input, so there is nothing to show. */
const isWithheld = (run: AgentRun) =>
  run.status === "blocked" && run.blockedStage === "input";

function RunEntry({ run }: { run: AgentRun }) {
  const failed = run.status === "failed";
  const running = run.status === "running";
  const awaiting = run.status === "awaiting_approval";
  const rejected = run.status === "rejected";
  const blocked = run.status === "blocked";
  const state = run.state ? STATE[run.state] : null;
  const source = SOURCE[run.source];
  const tokens = describeTokens(run);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge
          tone={
            awaiting
              ? "warn"
              : rejected
                ? "neutral"
                : running
                  ? "info"
                  : failed || blocked
                    ? "fail"
                    : "ok"
          }
        >
          <Dot />
          {awaiting
            ? "Awaiting approval"
            : rejected
              ? "Rejected"
              : running
                ? "Running"
                : blocked
                  ? "Blocked"
                  : failed
                    ? "Failed"
                    : "Succeeded"}
        </Badge>
        <Badge tone={source.tone}>
          {source.label}
          {run.source === "agent" && run.originAgentName
            ? ` · ${run.originAgentName}`
            : null}
        </Badge>
        {state && !awaiting && !rejected && !blocked ? (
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
        {tokens ? (
          <span className="font-mono text-xs text-muted" title={tokens.title}>
            {tokens.label}
          </span>
        ) : null}
        {run.outputTruncated ? (
          <Badge
            tone="warn"
            title="A model reply was cut by the output token limit"
          >
            Output truncated
          </Badge>
        ) : null}
        <time dateTime={run.createdAt} className="ml-auto text-xs text-muted">
          {formatDateTime(run.createdAt)}
        </time>
      </div>
      <div className="grid gap-x-8 gap-y-2 md:grid-cols-2">
        <Column label="INPUT">
          {isWithheld(run) ? (
            <span className="text-muted">
              Withheld: the content was blocked before it was stored.
            </span>
          ) : (
            <Markdown>{run.input}</Markdown>
          )}
        </Column>
        {awaiting ? (
          <Column label="OUTPUT">
            <span className="text-muted">Waiting for approval…</span>
          </Column>
        ) : rejected ? (
          <Column label="REJECTED">
            <span className="whitespace-pre-wrap">
              Nothing was executed.
              {run.rejectionReason ? ` Reason: ${run.rejectionReason}` : ""}
            </span>
          </Column>
        ) : running ? (
          <Column label="OUTPUT">
            <span className="text-muted">In progress…</span>
          </Column>
        ) : blocked ? (
          <BlockedColumn run={run} />
        ) : failed ? (
          <Column label="ERROR" tone="fail">
            <span className="text-tag-fail whitespace-pre-wrap">
              {describeRunError(run.error)}
            </span>
          </Column>
        ) : (
          <Column label="OUTPUT">
            <Markdown>{run.output || "(empty response)"}</Markdown>
          </Column>
        )}
      </div>
      {awaiting && run.plan ? (
        <ApprovalPrompt agentId={run.agentId} runId={run.id} plan={run.plan} />
      ) : run.plan ? (
        <details className="text-sm">
          <summary className="cursor-pointer font-mono text-xs text-muted">
            Plan
            {run.approvalDecision === "approved" ? " · approved" : ""}
          </summary>
          <div className="mt-2 rounded-md border border-line bg-paper/40 p-3">
            <Markdown>{run.plan}</Markdown>
          </div>
        </details>
      ) : null}
      {run.transitions.length > 0 ? (
        <Timeline transitions={run.transitions} />
      ) : null}
    </div>
  );
}

const ITEM = "border-t border-line px-4 py-3 first:border-t-0";

/** Runs of one conversation, oldest first, shown as a single history entry. */
function ConversationItem({ runs }: { runs: AgentRun[] }) {
  const first = runs[0] as AgentRun;
  const latest = runs[runs.length - 1] as AgentRun;
  const failed = latest.status === "failed";
  const awaiting = latest.status === "awaiting_approval";
  const rejected = latest.status === "rejected";
  const blocked = latest.status === "blocked";
  const pending =
    latest.status === "succeeded" && needsReply(latest.output ?? "");
  // The agent's answer to run N is the question the user's next message answers.
  const clarifications = runs.flatMap((run, index) => {
    const next = runs[index + 1];
    const answer = next && isWithheld(next) ? "(withheld)" : next?.input;
    const isLast = index === runs.length - 1;
    if (run.status !== "succeeded") return [];
    if (answer === undefined && !(isLast && pending)) return [];
    return [{ question: run.output ?? "", answer }];
  });
  return (
    <li className={cn("space-y-3", ITEM)} aria-label="Conversation">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Badge tone="info">Conversation</Badge>
        <Badge
          tone={
            failed || blocked
              ? "fail"
              : awaiting || pending
                ? "warn"
                : rejected
                  ? "neutral"
                  : "ok"
          }
        >
          <Dot />
          {blocked
            ? "Blocked"
            : failed
              ? "Failed"
              : awaiting
                ? "Awaiting approval"
                : rejected
                  ? "Rejected"
                  : pending
                    ? "Waiting for reply"
                    : "Succeeded"}
        </Badge>
        <span className="font-mono text-xs text-muted">
          {runs.length} messages
        </span>
        <span
          className="font-mono text-xs text-muted"
          title="Total time of all messages"
        >
          {formatDuration(runs.reduce((sum, run) => sum + run.durationMs, 0))}
        </span>
        <time
          dateTime={latest.createdAt}
          className="ml-auto text-xs text-muted"
        >
          {formatDateTime(latest.createdAt)}
        </time>
      </div>

      <div className="space-y-3 rounded-md border border-line bg-paper/40 p-3 text-sm">
        <div className="space-y-1">
          <p className="font-mono text-[0.6875rem] tracking-wide text-muted">
            OBJECTIVE
          </p>
          {isWithheld(first) ? (
            <span className="text-muted">
              Withheld: the content was blocked before it was stored.
            </span>
          ) : (
            <Markdown>{first.input}</Markdown>
          )}
        </div>

        {blocked ? (
          <div className="space-y-1">
            <p className="font-mono text-[0.6875rem] tracking-wide text-tag-fail">
              BLOCKED
            </p>
            <p className="text-tag-fail">
              {describeBlock(latest).stage} · {describeBlock(latest).category}
            </p>
            <p className="text-muted">{describeBlock(latest).explanation}</p>
          </div>
        ) : failed ? (
          <div className="space-y-1">
            <p className="font-mono text-[0.6875rem] tracking-wide text-tag-fail">
              ERROR
            </p>
            <p className="text-tag-fail">{describeRunError(latest.error)}</p>
          </div>
        ) : awaiting && latest.plan ? (
          <ApprovalPrompt
            agentId={latest.agentId}
            runId={latest.id}
            plan={latest.plan}
          />
        ) : rejected ? (
          <p className="text-muted">
            Plan rejected. Nothing was executed.
            {latest.rejectionReason ? ` Reason: ${latest.rejectionReason}` : ""}
          </p>
        ) : !pending ? (
          <div className="space-y-1">
            <p className="font-mono text-[0.6875rem] tracking-wide text-muted">
              FINAL ANSWER
            </p>
            <Markdown>{latest.output || "(empty response)"}</Markdown>
          </div>
        ) : null}

        {clarifications.length > 0 ? (
          <div className="space-y-2">
            <p className="font-mono text-[0.6875rem] tracking-wide text-muted">
              CLARIFICATIONS
            </p>
            <ol className="list-decimal space-y-3 pl-5">
              {clarifications.map((item, index) => (
                <li key={index} className="space-y-1">
                  <div className="flex gap-2">
                    <span className="font-semibold">Q:</span>
                    <Markdown className="flex-1">{item.question}</Markdown>
                  </div>
                  <div className="flex gap-2">
                    <span className="font-semibold">A:</span>
                    {item.answer === undefined ? (
                      <span className="text-muted">(pending)</span>
                    ) : (
                      <Markdown className="flex-1">{item.answer}</Markdown>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer font-mono text-xs text-muted">
          Messages · {runs.length}
        </summary>
        <ol className="mt-3 space-y-4 border-l-2 border-line pl-4">
          {runs.map((run) => (
            <li key={run.id}>
              <RunEntry run={run} />
            </li>
          ))}
        </ol>
      </details>
    </li>
  );
}

type HistoryEntry = AgentRun | AgentRun[];

/** Groups runs sharing a conversation id; the list stays newest first. */
export function groupRuns(runs: AgentRun[]): HistoryEntry[] {
  const groups = new Map<string, AgentRun[]>();
  for (const run of runs) {
    if (!run.conversationId) continue;
    groups.set(run.conversationId, [
      run,
      ...(groups.get(run.conversationId) ?? []),
    ]);
  }
  const placed = new Set<string>();
  const entries: HistoryEntry[] = [];
  for (const run of runs) {
    const id = run.conversationId;
    const group = id ? groups.get(id) : undefined;
    if (!id || !group || group.length < 2) {
      entries.push(run);
    } else if (!placed.has(id)) {
      placed.add(id);
      entries.push(group);
    }
  }
  return entries;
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
            {groupRuns(data).map((entry) =>
              Array.isArray(entry) ? (
                <ConversationItem key={entry[0]?.conversationId} runs={entry} />
              ) : (
                <li key={entry.id} className={ITEM}>
                  <RunEntry run={entry} />
                </li>
              ),
            )}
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
