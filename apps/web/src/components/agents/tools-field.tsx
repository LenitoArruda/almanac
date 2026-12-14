import { Wrench } from "lucide-react";
import { Hint } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { useTools } from "@/hooks/agents";

/** Tools that look things up outside the RAG; unavailable while a rag.* tool is on (spec 013). */
export const EXTERNAL_LOOKUP_TOOL_IDS = [
  "web_search",
  "openai",
  "get_temperature",
];
const isRagTool = (id: string) => id.startsWith("rag.");

/** Lists every tool the platform offers; the agent can use only the checked ones. */
export function ToolsField({
  value,
  onChange,
  error,
  requiresLoop = false,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  error?: string;
  /** Single shot cannot use tools (spec 010): enabling is blocked until Loop mode is chosen. */
  requiresLoop?: boolean;
}) {
  const { data, isPending, isError } = useTools();

  const ragOn = value.some(isRagTool);

  function toggle(id: string, checked: boolean) {
    if (!checked) {
      onChange(value.filter((item) => item !== id));
      return;
    }
    const next = new Set([...value, id]);
    // RAG-only mode: enabling a rag.* tool removes the external lookup tools.
    if (isRagTool(id)) {
      for (const external of EXTERNAL_LOOKUP_TOOL_IDS) next.delete(external);
    }
    onChange([...next]);
  }

  return (
    <fieldset className="space-y-3 border-t border-line pt-6">
      <legend className="mb-2 font-display text-xl">Tools</legend>
      <Hint>
        {requiresLoop
          ? "Tools only work in Loop mode. Switch the execution mode to Loop to enable them."
          : "The agent can only use the tools you enable here."}
      </Hint>

      {isPending ? (
        <div role="status" aria-label="Loading tools" className="space-y-2">
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      ) : isError ? (
        <p role="alert" className="text-accent">
          Tools could not be loaded. Reload the page to try again.
        </p>
      ) : (
        <ul className="space-y-4">
          {data.map((tool) => {
            const checkboxId = `tool-${tool.id}`;
            const blocked = ragOn && EXTERNAL_LOOKUP_TOOL_IDS.includes(tool.id);
            return (
              <li key={tool.id} className="space-y-1">
                <label
                  htmlFor={checkboxId}
                  className="flex items-center gap-2 text-sm font-medium"
                >
                  <input
                    id={checkboxId}
                    type="checkbox"
                    className="size-4 accent-accent"
                    checked={value.includes(tool.id)}
                    disabled={
                      blocked || (requiresLoop && !value.includes(tool.id))
                    }
                    onChange={(event) => toggle(tool.id, event.target.checked)}
                  />
                  <Wrench aria-hidden="true" className="size-3.5 text-muted" />
                  {tool.name}
                </label>
                <p className="pl-6 text-sm text-muted">{tool.description}</p>
                {blocked ? (
                  <p className="pl-6 text-sm text-muted">
                    Unavailable while RAG tools are enabled: the agent may only
                    search the RAG.
                  </p>
                ) : null}
                <p className="pl-6 font-mono text-xs text-muted">
                  {tool.parameters
                    .map((p) => `${p.name}: ${p.type}`)
                    .join(", ")}
                </p>
              </li>
            );
          })}
        </ul>
      )}
      {error ? (
        <p role="alert" className="text-sm text-accent">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
