import { Link } from "react-router";
import { ApprovalPrompt } from "@/components/agents/approval-prompt";
import { Markdown } from "@/components/ui/markdown";
import { cn } from "@/lib/utils";

export type ChatApproval = {
  agentId: string;
  runId: string;
  plan: string;
  state: "pending" | "approved" | "rejected";
};

export type ChatMessageModel =
  | { id: string; role: "user"; text: string; commandAgent?: string | null }
  | {
      id: string;
      role: "assistant";
      text: string;
      agentName: string | null;
      /** Who picked the agent: the router (JEV) or the user, with a slash command (spec 041). */
      chosenBy?: "router" | "user";
      status:
        | "routing"
        | "running"
        | "streaming"
        | "done"
        | "stopped"
        | "error"
        | "none";
      /** Fixed, human-readable notice (errors and "no agent"). */
      notice: string | null;
      noAgents: boolean;
      approval: ChatApproval | null;
    };

const STATUS_LABEL: Record<string, string> = {
  routing: "Choosing an agent…",
  running: "Working…",
};

export function ChatMessage({
  message,
  onApproved,
  onRejected,
}: {
  message: ChatMessageModel;
  onApproved: (messageId: string, output: string) => void;
  onRejected: (messageId: string) => void;
}) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-lg bg-ink px-3.5 py-2 text-sm whitespace-pre-wrap text-surface">
          {message.commandAgent ? (
            <span className="mr-2 rounded bg-surface/20 px-1.5 py-0.5 font-mono text-xs">
              /{message.commandAgent}
            </span>
          ) : null}
          {message.text}
        </p>
      </div>
    );
  }

  const { status, approval } = message;
  const working = status === "routing" || status === "running";
  return (
    <div className="flex">
      <div
        className={cn(
          "max-w-[92%] space-y-2 text-sm",
          status === "error" && "text-accent",
        )}
        data-status={status}
      >
        {message.agentName ? (
          <p className="font-mono text-[0.6875rem] tracking-wide text-muted">
            {message.agentName.toUpperCase()}
            {message.chosenBy === "user" ? " · CHOSEN BY YOU" : ""}
          </p>
        ) : null}
        {working ? (
          <p className="text-muted" role="status">
            {STATUS_LABEL[status]}
          </p>
        ) : null}
        {message.text ? <Markdown>{message.text}</Markdown> : null}
        {approval && approval.state === "pending" ? (
          <ApprovalPrompt
            agentId={approval.agentId}
            runId={approval.runId}
            plan={approval.plan}
            onApproved={(output) => onApproved(message.id, output)}
            onRejected={() => onRejected(message.id)}
          />
        ) : null}
        {approval?.state === "rejected" ? (
          <p className="text-muted">Rejected. Nothing was executed.</p>
        ) : null}
        {message.notice ? <p role="alert">{message.notice}</p> : null}
        {message.noAgents ? (
          <p>
            <Link className="underline underline-offset-4" to="/agents/new">
              Create an agent
            </Link>
          </p>
        ) : null}
        {status === "stopped" ? <p className="text-muted">Stopped.</p> : null}
      </div>
    </div>
  );
}
