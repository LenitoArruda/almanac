import { Wrench } from "lucide-react";
import { Hint } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { useTools } from "@/hooks/agents";

/** Lists every tool the platform offers; the agent can use only the checked ones. */
export function ToolsField({
  value,
  onChange,
  error,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  error?: string;
}) {
  const { data, isPending, isError } = useTools();

  function toggle(id: string, checked: boolean) {
    onChange(
      checked
        ? [...new Set([...value, id])]
        : value.filter((item) => item !== id),
    );
  }

  return (
    <fieldset className="space-y-3 border-t border-line pt-6">
      <legend className="mb-2 font-display text-xl">Tools</legend>
      <Hint>The agent can only use the tools you enable here.</Hint>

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
                    onChange={(event) => toggle(tool.id, event.target.checked)}
                  />
                  <Wrench aria-hidden="true" className="size-3.5 text-muted" />
                  {tool.name}
                </label>
                <p className="pl-6 text-sm text-muted">{tool.description}</p>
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
