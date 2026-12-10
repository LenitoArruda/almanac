import { Badge } from "@/components/ui/badge";
import type { AgentStatus } from "@/lib/api/types";

export function StatusBadge({ status }: { status: AgentStatus }) {
  return (
    <Badge tone={status === "active" ? "ok" : "neutral"}>
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {status === "active" ? "Active" : "Draft"}
    </Badge>
  );
}
