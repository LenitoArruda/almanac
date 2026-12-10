import { useParams } from "react-router";
import { AgentForm } from "@/components/agents/agent-form";
import {
  ErrorState,
  NotFoundState,
  PageSkeleton,
} from "@/components/layout/states";
import { useAgent } from "@/hooks/agents";
import { ApiError } from "@/lib/api/client";
import { isUuid } from "@/lib/format";

export function CreateAgentPage() {
  return (
    <div className="space-y-8">
      <h1 className="text-4xl">New agent</h1>
      <AgentForm />
    </div>
  );
}

export function EditAgentPage() {
  const { id } = useParams();
  const { data: agent, isPending, error, refetch } = useAgent(id);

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

  return (
    <div className="space-y-8">
      <h1 className="text-4xl break-words">Edit {agent.name}</h1>
      <AgentForm key={agent.id} agent={agent} />
    </div>
  );
}
