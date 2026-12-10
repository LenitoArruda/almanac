import { Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useDeleteAgent } from "@/hooks/agents";
import { ApiError } from "@/lib/api/client";
import type { Agent } from "@/lib/api/types";

export function DeleteAgentDialog({ agent }: { agent: Agent }) {
  const [open, setOpen] = useState(false);
  const mutation = useDeleteAgent(agent.id);
  const navigate = useNavigate();

  function confirm() {
    if (mutation.isPending) return;
    mutation.mutate(undefined, {
      onSuccess: () => {
        toast.success("Agent deleted");
        setOpen(false);
        void navigate("/agents");
      },
      onError: (error) => {
        if (error instanceof ApiError && error.status === 404) {
          toast.info("This agent was already deleted");
          setOpen(false);
          void navigate("/agents");
          return;
        }
        toast.error(
          error instanceof ApiError
            ? `Could not delete agent. ${error.message}`
            : "Could not delete agent.",
        );
      },
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (mutation.isPending ? undefined : setOpen(next))}
    >
      <DialogTrigger asChild>
        <Button variant="secondary" className="text-accent">
          <Trash2 aria-hidden="true" className="size-4" />
          Delete agent
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle className="pr-8 font-display text-2xl break-words">
          Delete “{agent.name}”?
        </DialogTitle>
        <DialogDescription className="mt-2 text-muted">
          This permanently deletes the agent and its triggers. This cannot be
          undone.
        </DialogDescription>
        <div className="mt-6 flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="secondary" disabled={mutation.isPending}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            onClick={confirm}
            disabled={mutation.isPending}
          >
            {mutation.isPending ? "Deleting…" : "Delete agent"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
