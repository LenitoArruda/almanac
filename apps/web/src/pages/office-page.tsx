import { ArrowLeft, Maximize, Minimize, Plus } from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { AgentDetailPanel } from "@/components/office/agent-detail-panel";
import {
  PromptSessions,
  usePromptHosts,
} from "@/components/office/agent-prompt-dock";
import { ConnectionIndicator } from "@/components/live/connection-indicator";
import { LiveAgentRow } from "@/components/live/live-agent-row";
import { ErrorState } from "@/components/layout/states";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useLiveAgents } from "@/hooks/live-agents";
import { useOfficeQuality, useSceneTheme } from "@/hooks/office";
import { ChainPulseTracker, PulseFeed } from "@/lib/office/chain";
import { buildMotion } from "@/lib/office/motion";
import { buildRobots } from "@/lib/office/robots";
import { QUALITY_LABEL, type QualityChoice } from "@/lib/office/quality";
import { clearHandoff, peekHandoff } from "@/lib/office/open-in-3d";
import { isWebGLAvailable } from "@/lib/office/webgl";

/** Three.js and the engine live in this chunk, fetched only when the page needs a scene. */
const OfficeCanvas = lazy(() => import("@/components/office/office-canvas"));

const REMOVED_NOTICE_MS = 6000;

type Selection = { id: string; name: string };

function FullscreenButton() {
  const [on, setOn] = useState(() => Boolean(document.fullscreenElement));
  useEffect(() => {
    const sync = () => setOn(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  if (!document.fullscreenEnabled) return null;
  return (
    <Button
      variant="secondary"
      size="icon"
      aria-label={on ? "Exit full screen" : "Enter full screen"}
      onClick={() =>
        void (document.fullscreenElement
          ? document.exitFullscreen()
          : document.documentElement.requestFullscreen())
      }
    >
      {on ? (
        <Minimize aria-hidden="true" className="size-4" />
      ) : (
        <Maximize aria-hidden="true" className="size-4" />
      )}
    </Button>
  );
}

function EmptyOffice() {
  return (
    <section className="pointer-events-auto max-w-sm space-y-3 rounded-lg border border-line bg-surface/95 p-5 shadow-xl backdrop-blur-md">
      <h2 className="text-2xl">The office is empty</h2>
      <p className="text-muted">
        Create an agent and its robot takes a desk here, live.
      </p>
      <Button asChild variant="primary">
        <Link to="/agents/new">
          <Plus aria-hidden="true" className="size-4" />
          New agent
        </Link>
      </Button>
    </section>
  );
}

/**
 * The 3D office (spec 027): full screen, outside the console shell. One robot
 * per agent, state shown by look, details on click. Without WebGL it falls back
 * to the live list from spec 026, with the same details panel.
 */
export function OfficePage() {
  // Chain pulses (spec 029): the hook hands over live events, the tracker orders and
  // de-duplicates them, and the scene listens on the feed.
  const [pulseFeed] = useState(() => new PulseFeed());
  const [pulseTracker] = useState(() => new ChainPulseTracker());
  const { rows, links, status, connection, retry, reconnect } = useLiveAgents(
    undefined,
    {
      onChain: (event) => {
        const pulse = pulseTracker.accept(event, Date.now());
        if (pulse) pulseFeed.emit(pulse);
      },
    },
  );
  const quality = useOfficeQuality();
  const theme = useSceneTheme();
  const [params] = useSearchParams();
  const [webgl, setWebgl] = useState(() => isWebGLAvailable());
  const [selected, setSelected] = useState<Selection | null>(null);
  // Spec 033: `?agent=` selects an agent once the list is known; a prompt handed over by the
  // agent page runs in that agent's panel, once. Unknown and foreign ids look the same (spec 016).
  const requestedId = params.get("agent");
  const [handoff, setHandoff] = useState(() => peekHandoff(requestedId));
  const [linkHandled, setLinkHandled] = useState(false);
  const [removedNotice, setRemovedNotice] = useState<string | null>(null);

  const robots = useMemo(() => buildRobots(rows), [rows]);
  const motion = useMemo(() => buildMotion(rows), [rows]);
  const selectedRow = selected
    ? rows.find((r) => r.agent.id === selected.id)
    : undefined;

  if (requestedId && !linkHandled && status === "ready") {
    setLinkHandled(true);
    const row = rows.find((r) => r.agent.id === requestedId);
    if (row) setSelected({ id: requestedId, name: row.agent.name });
    else {
      setHandoff(null);
      setRemovedNotice("That agent is not available.");
    }
  }
  // The selected agent was removed: close the panel and say so (CA7).
  if (selected && status === "ready" && !selectedRow) {
    setSelected(null);
    setRemovedNotice(`${selected.name} was removed.`);
  }
  // Keep the shown name current for the notice.
  if (selected && selectedRow && selectedRow.agent.name !== selected.name) {
    setSelected({ id: selected.id, name: selectedRow.agent.name });
  }

  // The stored prompt is consumed on arrival, so a reload or a history step never reruns it.
  useEffect(() => clearHandoff(), []);

  useEffect(() => {
    if (!removedNotice) return;
    const timer = setTimeout(() => setRemovedNotice(null), REMOVED_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [removedNotice]);

  const select = (id: string | null) => {
    if (id === null) return setSelected(null);
    const row = rows.find((r) => r.agent.id === id);
    if (row) setSelected({ id, name: row.agent.name });
  };

  const selectedId = selected?.id ?? null;
  const promptHosts = usePromptHosts(
    selectedId,
    rows.map((r) => r.agent.id),
  );
  const close = () => setSelected(null);

  // After the panel closes, give the keyboard back to the control that opened it (the list's
  // "Details" button; the scene has no per-robot control to return to).
  const previousId = useRef<string | null>(null);
  useEffect(() => {
    const before = previousId.current;
    previousId.current = selectedId;
    if (before && !selectedId && document.activeElement === document.body) {
      document
        .querySelector<HTMLElement>(`[data-agent-select="${before}"]`)
        ?.focus();
    }
  }, [selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        // Esc leaves the prompt field first; the next Esc closes the panel (spec 032, CA6).
        const field = e.target;
        if (
          field instanceof HTMLElement &&
          field.closest("[data-office-panel]") &&
          (field instanceof HTMLTextAreaElement ||
            field instanceof HTMLInputElement)
        ) {
          field.blur();
          return;
        }
        setSelected(null);
      }
    };
    const onPointer = (e: PointerEvent) => {
      const target = e.target;
      if (!(target instanceof Element)) return;
      // The scene decides for itself (a robot selects, the floor deselects).
      if (
        target.closest(
          "[data-office-panel], [data-office-chrome], [data-agent-select], [data-office-canvas]",
        )
      )
        return;
      setSelected(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [selectedId]);

  const lost = connection === "reconnecting" || connection === "disconnected";
  const sceneLabel = webgl ? "Office scene" : "Agents";

  return (
    <div className="fixed inset-0 overflow-hidden bg-paper text-ink">
      <h1 className="sr-only">3D office</h1>

      {webgl ? (
        <div className="absolute inset-0" aria-label={sceneLabel}>
          <Suspense fallback={null}>
            <OfficeCanvas
              robots={robots}
              motion={motion}
              selectedId={selectedId}
              onSelect={select}
              chainLinks={links}
              pulseFeed={pulseFeed}
              quality={quality}
              theme={theme}
              showStats={params.get("fps") === "1"}
              onUnavailable={() => setWebgl(false)}
            />
          </Suspense>
        </div>
      ) : (
        <div className="absolute inset-0 overflow-y-auto px-4 pt-20 pb-10 sm:px-8">
          <div className="mx-auto max-w-3xl space-y-6">
            <p
              role="status"
              className="rounded-md border border-line bg-surface p-3 text-sm"
            >
              3D is not available in this browser, so the agents are listed
              instead. The list is live and every agent has the same details.
            </p>
            {status === "ready" && rows.length > 0 ? (
              <ul aria-label="Agents" className="border-b border-line">
                {rows.map((row) => (
                  <LiveAgentRow
                    key={row.agent.id}
                    row={row}
                    onSelect={select}
                  />
                ))}
              </ul>
            ) : null}
          </div>
        </div>
      )}

      <header
        data-office-chrome=""
        className="pointer-events-none absolute inset-x-0 top-0 z-20 flex flex-wrap items-center gap-2 p-3"
      >
        <Button
          asChild
          variant="secondary"
          className="pointer-events-auto bg-surface/90 backdrop-blur-sm"
        >
          <Link to="/agents">
            <ArrowLeft aria-hidden="true" className="size-4" />
            Console
          </Link>
        </Button>
        <p className="pointer-events-auto rounded-md border border-line bg-surface/90 px-2.5 py-1.5 text-sm backdrop-blur-sm">
          3D office
        </p>
        <div className="pointer-events-auto">
          <ConnectionIndicator status={connection} onRetry={reconnect} />
        </div>
        <div className="pointer-events-auto ml-auto flex items-center gap-2">
          {webgl ? (
            <label className="flex items-center gap-2 rounded-md border border-line bg-surface/90 px-2 py-1 text-sm backdrop-blur-sm">
              Quality
              <select
                value={quality.choice}
                onChange={(e) =>
                  quality.setChoice(e.target.value as QualityChoice)
                }
                className="rounded border border-line bg-surface px-1 py-0.5 text-sm"
              >
                <option value="auto">{`${QUALITY_LABEL.auto} (${QUALITY_LABEL[quality.level]})`}</option>
                <option value="high">{QUALITY_LABEL.high}</option>
                <option value="medium">{QUALITY_LABEL.medium}</option>
                <option value="low">{QUALITY_LABEL.low}</option>
              </select>
            </label>
          ) : null}
          <FullscreenButton />
          <ThemeToggle />
        </div>
      </header>

      <div
        role="status"
        aria-live="polite"
        className={
          removedNotice
            ? "absolute top-16 left-1/2 z-30 -translate-x-1/2 rounded-md border border-line bg-surface px-3 py-2 text-sm shadow-lg"
            : "sr-only"
        }
      >
        {removedNotice}
      </div>

      {status === "loading" ? (
        <div
          role="status"
          aria-label="Loading agents"
          className="absolute inset-0 z-10 grid place-items-center bg-paper/70"
        >
          <div className="w-64 space-y-2">
            <Skeleton className="h-6 w-2/3" />
            <Skeleton className="h-4 w-full" />
          </div>
        </div>
      ) : status === "error" ? (
        <div className="absolute inset-0 z-10 grid place-items-center bg-paper/80 p-6">
          <div className="max-w-md">
            <ErrorState
              title="The office could not be loaded"
              message="Check that the API is running, then try again."
              onRetry={retry}
            />
          </div>
        </div>
      ) : rows.length === 0 ? (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center p-6">
          <EmptyOffice />
        </div>
      ) : lost ? (
        <p className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-md border border-line bg-surface px-3 py-1.5 text-sm shadow-md">
          The connection was lost. Showing the last known state.
        </p>
      ) : null}

      {selectedRow ? (
        <div
          data-office-panel=""
          className="absolute top-16 right-3 bottom-3 z-30 flex w-[min(26rem,calc(100vw-1.5rem))] flex-col"
        >
          <AgentDetailPanel
            row={selectedRow}
            rows={rows}
            onClose={close}
            promptHost={promptHosts.selectedHost}
          />
        </div>
      ) : null}
      <PromptSessions
        hosts={promptHosts}
        autoRun={
          handoff
            ? {
                agentId: handoff.agentId,
                input: handoff.input,
                onStarted: () => setHandoff(null),
              }
            : undefined
        }
      />
    </div>
  );
}
