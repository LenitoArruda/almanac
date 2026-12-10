import { useId } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { useUpdateAgent } from "@/hooks/agents";
import { ApiError } from "@/lib/api/client";
import type { Agent } from "@/lib/api/types";

/** Activates or deactivates an agent in place (PATCH status), without opening the edit form. */
export function StatusToggle({ agent }: { agent: Agent }) {
  const mutation = useUpdateAgent(agent.id);
  const id = useId();
  const active = agent.status === "active";

  function change(next: boolean) {
    if (mutation.isPending) return;
    mutation.mutate(
      { status: next ? "active" : "draft" },
      {
        onSuccess: () =>
          toast.success(next ? "Agent activated" : "Agent deactivated"),
        onError: (error) =>
          toast.error(
            error instanceof ApiError
              ? `Could not change the status. ${error.message}`
              : "Could not change the status.",
          ),
      },
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Switch
        id={id}
        checked={active}
        disabled={mutation.isPending}
        onCheckedChange={change}
        aria-label="Active"
      />
      <label htmlFor={id} className="text-sm font-medium">
        {mutation.isPending ? "Saving…" : active ? "Active" : "Draft"}
      </label>
    </div>
  );
}
