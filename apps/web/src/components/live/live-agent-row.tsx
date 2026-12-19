import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { AgentRow } from "@/lib/live-agents";
import {
  SOURCE_LABEL,
  STATE_LABEL,
  stateTone,
  stepText,
} from "@/lib/live-labels";

export function LiveAgentRow({
  row,
  onSelect,
}: {
  row: AgentRow;
  /** Adds a "Details" button that opens the agent's details panel (spec 027). */
  onSelect?: (agentId: string) => void;
}) {
  const { agent, run, activeCount } = row;
  const step = run ? stepText(run) : "";
  return (
    <li className="space-y-1.5 border-t border-line py-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Link
          to={`/agents/${agent.id}`}
          className="text-lg underline-offset-4 hover:underline"
        >
          {agent.name}
        </Link>
        <Badge tone={agent.status === "active" ? "ok" : "neutral"}>
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full bg-current"
          />
          {agent.status === "active" ? "Active" : "Inactive"}
        </Badge>
        <Badge tone={stateTone(run?.state ?? null)}>
          {run ? STATE_LABEL[run.state] : "Idle"}
        </Badge>
        {activeCount > 1 ? (
          <Badge tone="info">{activeCount} runs active</Badge>
        ) : null}
        {run ? (
          <span className="text-xs text-muted">
            Started by {SOURCE_LABEL[run.source].toLowerCase()}
          </span>
        ) : null}
        {onSelect ? (
          <Button
            variant="secondary"
            className="min-h-7 px-2.5"
            data-agent-select={agent.id}
            aria-label={`Details for ${agent.name}`}
            onClick={() => onSelect(agent.id)}
          >
            Details
          </Button>
        ) : null}
      </div>
      <p className="truncate text-sm text-muted" title={step || undefined}>
        {run ? step || "No step reported yet." : "No runs yet."}
      </p>
    </li>
  );
}
