import { Bot, Clock, Webhook } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { Agent } from "@/lib/api/types";
import { TRIGGER_LABEL, triggerKinds } from "@/lib/format";

export function TriggerBadges({ agent }: { agent: Pick<Agent, "trigger"> }) {
  const kinds = triggerKinds(agent);
  if (kinds.length === 0) {
    return <Badge>No trigger</Badge>;
  }
  return (
    <>
      {kinds.map((kind) => (
        <Badge key={kind} tone={kind === "webhook" ? "warn" : "info"}>
          {kind === "webhook" ? (
            <Webhook aria-hidden="true" className="size-3" />
          ) : kind === "agent" ? (
            <Bot aria-hidden="true" className="size-3" />
          ) : (
            <Clock aria-hidden="true" className="size-3" />
          )}
          {TRIGGER_LABEL[kind]}
        </Badge>
      ))}
    </>
  );
}
