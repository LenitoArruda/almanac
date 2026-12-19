import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AgentRunPanel,
  type AutoRun,
} from "@/components/agents/agent-run-panel";
import { Skeleton } from "@/components/ui/skeleton";
import { useAgent } from "@/hooks/agents";

/**
 * Spec 032: one run panel (the same one the agent page uses) per agent opened
 * in the scene. Each panel lives in its own detached element, so the typed
 * text, the conversation and an unfinished run survive switching to another
 * agent or closing the details; only the selected agent's element is attached
 * to the details panel. Nothing typed for one agent can reach another.
 */
export type PromptHosts = {
  /** The element of the selected agent (null when nothing is selected). */
  selectedHost: HTMLElement | null;
  /** Every agent opened in this page visit, with its element. */
  hostsById: ReadonlyMap<string, HTMLElement>;
};

export function usePromptHosts(
  selectedId: string | null,
  knownIds: readonly string[],
): PromptHosts {
  // One stable element per agent; the list of opened ids drives the rendering.
  const [elements] = useState(() => new Map<string, HTMLElement>());
  const [opened, setOpened] = useState<string[]>([]);
  const known = new Set(knownIds);
  const kept = known.size > 0 ? opened.filter((id) => known.has(id)) : opened;
  const next =
    selectedId && !kept.includes(selectedId) ? [...kept, selectedId] : kept;
  if (next.length !== opened.length || next.some((id, i) => id !== opened[i])) {
    for (const id of next)
      if (!elements.has(id)) elements.set(id, document.createElement("div"));
    for (const id of [...elements.keys()])
      if (!next.includes(id)) elements.delete(id);
    setOpened(next);
  }
  const hostsById = new Map<string, HTMLElement>();
  for (const id of next) {
    const el = elements.get(id);
    if (el) hostsById.set(id, el);
  }
  return {
    selectedHost: selectedId ? (hostsById.get(selectedId) ?? null) : null,
    hostsById,
  };
}

function Session({ agentId, autoRun }: { agentId: string; autoRun?: AutoRun }) {
  const agent = useAgent(agentId);
  if (agent.isPending) return <Skeleton className="h-24 w-full" />;
  if (agent.isError)
    return (
      <p className="text-xs text-muted">
        The agent could not be loaded, so it cannot run from here.
      </p>
    );
  return <AgentRunPanel agent={agent.data} autoRun={autoRun} />;
}

/** Keeps every opened agent's run panel mounted, outside the details panel. */
export function PromptSessions({
  hosts,
  autoRun,
}: {
  hosts: PromptHosts;
  /** A prompt handed over from the agent page (spec 033), for that agent only. */
  autoRun?: AutoRun & { agentId: string };
}) {
  return (
    <>
      {[...hosts.hostsById].map(([id, host]) =>
        createPortal(
          <Session
            agentId={id}
            autoRun={autoRun?.agentId === id ? autoRun : undefined}
          />,
          host,
          id,
        ),
      )}
    </>
  );
}

/** Where the selected agent's run panel shows inside the details panel. */
export function PromptSlot({ host }: { host: HTMLElement | null }) {
  const slot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const parent = slot.current;
    if (!parent || !host) return;
    parent.appendChild(host);
    return () => {
      if (host.parentNode === parent) parent.removeChild(host);
    };
  }, [host]);
  return <div ref={slot} />;
}
