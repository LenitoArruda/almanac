import { Pencil } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { AgentMemorySection } from "@/components/agents/agent-memory-section";
import { AgentRunPanel } from "@/components/agents/agent-run-panel";
import { AgentToolsSection } from "@/components/agents/agent-tools-section";
import { RunHistory } from "@/components/agents/run-history";
import { StatusToggle } from "@/components/agents/status-toggle";
import { TriggerBadges } from "@/components/agents/trigger-badges";
import { DeleteAgentDialog } from "@/components/agents/delete-agent-dialog";
import { WebhookTester } from "@/components/agents/webhook-tester";
import { WebhookUrl } from "@/components/agents/webhook-url";
import {
  ErrorState,
  NotFoundState,
  PageSkeleton,
} from "@/components/layout/states";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/field";
import { useAgent, useAgents } from "@/hooks/agents";
import { ApiError } from "@/lib/api/client";
import { formatDateTime, isUuid } from "@/lib/format";
import {
  officeLink,
  readOpenIn3d,
  stashHandoff,
  writeOpenIn3d,
} from "@/lib/office/open-in-3d";
import { isWebGLAvailable } from "@/lib/office/webgl";

export function AgentDetailPage() {
  const { id } = useParams();
  const { data: agent, isPending, error, refetch } = useAgent(id);
  const { data: agents } = useAgents();
  const navigate = useNavigate();
  const [openIn3d, setOpenIn3d] = useState(readOpenIn3d);
  const [webgl] = useState(isWebGLAvailable);

  if (!id || !isUuid(id)) return <NotFoundState />;
  if (error instanceof ApiError && error.status === 404)
    return <NotFoundState />;
  if (error) {
    return (
      <ErrorState
        title="Agent could not be loaded"
        message={
          error instanceof ApiError ? error.message : "Unexpected error."
        }
        onRetry={() => void refetch()}
      />
    );
  }
  if (isPending) return <PageSkeleton label="Loading agent" />;

  const webhook = agent.trigger?.webhook;
  const cron = agent.trigger?.cron;
  const chained = agent.trigger?.agent;
  const chainedTarget = agents?.find((item) => item.id === chained?.agentId);

  return (
    <article className="space-y-8">
      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h1 className="text-4xl break-words">{agent.name}</h1>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary">
              <Link to={`/agents/${agent.id}/edit`}>
                <Pencil aria-hidden="true" className="size-4" />
                Edit agent
              </Link>
            </Button>
            <DeleteAgentDialog agent={agent} />
          </div>
        </div>
        <p className="text-muted">
          {agent.description ?? <em>No description</em>}
        </p>
        <div className="flex flex-wrap gap-1.5">
          <StatusToggle agent={agent} />
          <TriggerBadges agent={agent} />
        </div>
      </header>

      <dl
        aria-label="Agent settings"
        className="grid grid-cols-2 divide-line rounded-md border border-line bg-surface text-sm md:grid-cols-3 md:divide-x lg:grid-cols-6"
      >
        {[
          ["Model", agent.model, "font-mono text-xs break-all"],
          ["Temperature", String(agent.temperature), "font-mono text-xs"],
          [
            "Execution",
            agent.executionMode === "loop"
              ? `Loop · max ${agent.maxIterations}`
              : "Single shot",
            "",
          ],
          [
            "Approval",
            agent.requiresApproval ? "Required" : "Not required",
            "",
          ],
          ["Created", formatDateTime(agent.createdAt), ""],
          ["Updated", formatDateTime(agent.updatedAt), ""],
        ].map(([label, value, extra]) => (
          <div
            key={label}
            className="space-y-1 border-b border-line p-4 md:border-b-0"
          >
            <dt className="text-muted">{label}</dt>
            <dd className={extra}>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="-mt-4 text-xs text-muted">
        ID <span className="font-mono break-all">{agent.id}</span>
      </p>

      <div>
        <div className="min-w-0 space-y-10">
          <section aria-labelledby="instructions-heading" className="space-y-2">
            <h2 id="instructions-heading" className="text-xl">
              System prompt
            </h2>
            <pre
              tabIndex={0}
              className="max-h-96 overflow-auto rounded-md border border-line bg-surface p-4 font-sans text-sm leading-relaxed break-words whitespace-pre-wrap"
            >
              {agent.instructions}
            </pre>
          </section>

          <AgentToolsSection agent={agent} />

          <AgentMemorySection agent={agent} />

          <section aria-labelledby="trigger-heading" className="space-y-6">
            <h2 id="trigger-heading" className="text-xl">
              Trigger
            </h2>

            <div className="space-y-2">
              <h3 className="text-base font-sans font-semibold">Webhook</h3>
              {webhook ? (
                <>
                  <WebhookUrl token={webhook.token} />
                  <div className="space-y-2 border-t border-line pt-4">
                    <h4 className="text-sm font-semibold">Test webhook</h4>
                    <WebhookTester token={webhook.token} />
                  </div>
                </>
              ) : (
                <Hint>
                  Webhook is disabled. Enable it in Edit agent to get a URL that
                  starts this agent.
                </Hint>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-sans font-semibold">Schedule</h3>
              {cron ? (
                <>
                  <code className="inline-block rounded-md border border-line bg-surface px-3 py-2 font-mono text-sm">
                    {cron.expression}
                  </code>
                  <Hint>Runs on this cron schedule in UTC.</Hint>
                  <div className="space-y-1 pt-2">
                    <h4 className="text-sm font-semibold">Schedule prompt</h4>
                    {cron.prompt ? (
                      <p className="text-sm break-words whitespace-pre-wrap">
                        {cron.prompt}
                      </p>
                    ) : (
                      <Hint>
                        None set. The default scheduled-run message is used.
                      </Hint>
                    )}
                  </div>
                </>
              ) : (
                <Hint>Schedule is disabled.</Hint>
              )}
            </div>

            <div className="space-y-2">
              <h3 className="text-base font-sans font-semibold">Agent</h3>
              {chained ? (
                <>
                  <p className="text-sm">
                    Runs{" "}
                    {chainedTarget ? (
                      <Link
                        to={`/agents/${chained.agentId}`}
                        className="font-semibold underline"
                      >
                        {chainedTarget.name}
                      </Link>
                    ) : (
                      <code className="font-mono">{chained.agentId}</code>
                    )}{" "}
                    after each successful run.
                  </p>
                  <Hint>
                    The run output is passed as the next agent's input.
                  </Hint>
                </>
              ) : (
                <Hint>Agent trigger is disabled.</Hint>
              )}
            </div>
          </section>

          {cron ? null : (
            <section aria-labelledby="run-heading" className="space-y-2">
              <h2 id="run-heading" className="sr-only">
                Run agent
              </h2>
              {/* Keyed by agent so the prompt and output never leak between agents. */}
              <AgentRunPanel
                key={agent.id}
                agent={agent}
                openIn3d={{
                  enabled: openIn3d,
                  available: webgl,
                  onChange: (on) => {
                    setOpenIn3d(on);
                    writeOpenIn3d(on);
                  },
                  // The prompt rides in session storage, never in the URL (spec 033).
                  onOpen: (input) => {
                    if (!stashHandoff({ agentId: agent.id, input }))
                      return false;
                    void navigate(officeLink(agent.id));
                    return true;
                  },
                }}
              />
            </section>
          )}

          <RunHistory agentId={agent.id} />
        </div>
      </div>
    </article>
  );
}
