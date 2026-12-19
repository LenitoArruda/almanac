import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";
import type { SlashAgent } from "@/lib/slash-commands";

export type SlashMenuStatus = "ready" | "loading" | "error";

export const SLASH_LISTBOX_ID = "chat-slash-listbox";
export const slashOptionId = (agentId: string) => `chat-slash-${agentId}`;

/**
 * Popup of slash commands above the chat field (spec 041): the active agents
 * of the account. The field keeps the focus; this list is driven by the
 * field's keyboard handler through `aria-activedescendant`.
 */
export function SlashMenu({
  status,
  agents,
  total,
  activeIndex,
  onSelect,
  onHover,
  onRetry,
}: {
  status: SlashMenuStatus;
  /** Agents that match the filter. */
  agents: readonly SlashAgent[];
  /** Active agents of the account before filtering. */
  total: number;
  activeIndex: number;
  onSelect: (agent: SlashAgent) => void;
  onHover: (index: number) => void;
  onRetry: () => void;
}) {
  const activeRef = useRef<HTMLLIElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, agents]);

  const box =
    "absolute inset-x-0 bottom-full z-10 mb-2 max-h-64 overflow-y-auto rounded-lg border border-line bg-surface shadow-lg";

  if (status === "loading") {
    return (
      <div className={cn(box, "p-3 text-sm text-muted")} role="status">
        Loading agents…
      </div>
    );
  }
  if (status === "error") {
    return (
      <div className={cn(box, "p-3 text-sm")} role="alert">
        Could not load the agents.{" "}
        <button
          type="button"
          className="underline underline-offset-4"
          onClick={onRetry}
        >
          Try again
        </button>
      </div>
    );
  }
  if (total === 0) {
    return (
      <div className={cn(box, "p-3 text-sm")} role="status">
        No active agents.{" "}
        <Link className="underline underline-offset-4" to="/agents/new">
          Create an agent
        </Link>
      </div>
    );
  }
  if (agents.length === 0) {
    return (
      <div className={cn(box, "p-3 text-sm text-muted")} role="status">
        No agent found
      </div>
    );
  }

  return (
    <div className={box}>
      <p className="sr-only" role="status">
        {agents.length} {agents.length === 1 ? "agent" : "agents"} available
      </p>
      <ul
        id={SLASH_LISTBOX_ID}
        role="listbox"
        aria-label="Agents"
        className="p-1"
      >
        {agents.map((agent, index) => {
          const active = index === activeIndex;
          return (
            <li
              key={agent.id}
              id={slashOptionId(agent.id)}
              ref={active ? activeRef : undefined}
              role="option"
              aria-selected={active}
              className={cn(
                "cursor-pointer rounded-md px-3 py-2 text-sm",
                active && "bg-ink/10",
              )}
              // Keep the focus in the field: the click must not blur it first.
              onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => onHover(index)}
              onClick={() => onSelect(agent)}
            >
              <span className="font-medium">/{agent.name}</span>
              {agent.description ? (
                <span className="ml-2 line-clamp-1 text-muted">
                  {agent.description}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
