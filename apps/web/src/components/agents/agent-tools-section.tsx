import { Check, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Hint } from "@/components/ui/field";
import { useTools } from "@/hooks/agents";
import type { Agent } from "@/lib/api/types";

/** Detail view: every available tool, marked as enabled or not for this agent. */
export function AgentToolsSection({ agent }: { agent: Agent }) {
  const { data, isPending, isError } = useTools();

  return (
    <section aria-labelledby="tools-heading" className="space-y-3">
      <h2 id="tools-heading" className="text-xl">
        Tools
      </h2>
      {isPending ? (
        <Hint>Loading tools…</Hint>
      ) : isError ? (
        <Hint>Tools could not be loaded.</Hint>
      ) : (
        <ul className="border-b border-line">
          {data.map((tool) => {
            const enabled = agent.tools.includes(tool.id);
            return (
              <li key={tool.id} className="space-y-1 border-t border-line py-3">
                <p className="flex items-center gap-2 text-sm font-medium">
                  {enabled ? (
                    <Check aria-hidden="true" className="size-4" />
                  ) : (
                    <Minus aria-hidden="true" className="size-4 text-muted" />
                  )}
                  {tool.name}
                  <Badge tone={enabled ? "ok" : "neutral"}>
                    {enabled ? "Enabled" : "Not enabled"}
                  </Badge>
                </p>
                <p className="pl-6 text-sm text-muted">{tool.description}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
