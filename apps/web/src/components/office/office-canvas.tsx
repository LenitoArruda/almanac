import { Minus, Plus, ScanSearch } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { OfficeQuality } from "@/hooks/office";
import { usePrefersReducedMotion } from "@/hooks/reduced-motion";
import type { ChainLink } from "@/lib/live-agents";
import type { PulseFeed } from "@/lib/office/chain";
import { tripOf } from "@/lib/office/chain-walk";
import { ChainLines } from "@/lib/office/engine/chain-lines";
import { OfficeEngine } from "@/lib/office/engine/engine";
import type { SceneTheme } from "@/lib/office/engine/materials";
import type { MotionIntent } from "@/lib/office/motion";
import type { RobotModel } from "@/lib/office/robots";

type Props = {
  robots: readonly RobotModel[];
  /** Where each robot goes and what its bubble says (spec 028). */
  motion: ReadonlyMap<string, MotionIntent>;
  selectedId: string | null;
  /** A robot was clicked (`id`) or the floor was (`null`). */
  onSelect: (id: string | null) => void;
  /** Chain lines to draw (spec 029) and where their pulses come from. */
  chainLinks: readonly ChainLink[];
  pulseFeed: PulseFeed;
  quality: OfficeQuality;
  theme: SceneTheme;
  showStats: boolean;
  /** The 3D scene could not start or lost its WebGL context. */
  onUnavailable: () => void;
};

type Stats = { fps: number; calls: number; triangles: number; cpuMs: number };

/**
 * The 3D office on a canvas. This is the only module (with the engine) that
 * imports Three.js, and the page loads it with `import()` so the rest of the
 * console never pays for it (CA12). React only passes data in; the engine owns
 * the scene graph.
 */
export default function OfficeCanvas({
  robots,
  motion,
  selectedId,
  onSelect,
  chainLinks,
  pulseFeed,
  quality,
  theme,
  showStats,
  onUnavailable,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const labelsRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<OfficeEngine | null>(null);
  const chainRef = useRef<ChainLines | null>(null);
  const callbacks = useRef({ onSelect, onUnavailable, adapt: quality.adapt });
  const [stats, setStats] = useState<Stats | null>(null);
  const reducedMotion = usePrefersReducedMotion();

  useEffect(() => {
    callbacks.current = { onSelect, onUnavailable, adapt: quality.adapt };
  });

  // Creates the engine once; the effects below (declared after, so they run after) feed it.
  useEffect(() => {
    const container = containerRef.current;
    const labels = labelsRef.current;
    if (!container || !labels) return;
    try {
      engineRef.current = new OfficeEngine({
        container,
        labels,
        theme,
        quality: quality.level,
        autoAdapt: quality.choice === "auto",
        onSelect: (id) => callbacks.current.onSelect(id),
        onContextLost: () => callbacks.current.onUnavailable(),
        onStats: setStats,
        onAdapt: (level) => callbacks.current.adapt(level),
      });
    } catch {
      callbacks.current.onUnavailable();
    }
    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
    // The engine is created once; later changes go through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Chain lines and pulses (spec 029): a separate layer on top of the engine.
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const lines = new ChainLines(engine, pulseFeed, theme);
    chainRef.current = lines;
    return () => {
      lines.dispose();
      chainRef.current = null;
    };
    // Created once per engine and feed; links, selection and theme go through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pulseFeed]);

  // The people walk the triggers too (spec 034).
  useEffect(
    () =>
      pulseFeed.subscribe((pulse) =>
        engineRef.current?.walkChain(tripOf(pulse, 0)),
      ),
    [pulseFeed],
  );

  useEffect(() => {
    chainRef.current?.setLinks(chainLinks);
  }, [chainLinks]);

  useEffect(() => {
    chainRef.current?.setSelected(selectedId);
  }, [selectedId]);

  useEffect(() => {
    chainRef.current?.setTheme(theme);
  }, [theme]);

  useEffect(() => {
    engineRef.current?.update(robots);
  }, [robots]);

  useEffect(() => {
    engineRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    engineRef.current?.setMotion(motion);
  }, [motion, robots]);

  useEffect(() => {
    engineRef.current?.setSelected(selectedId);
  }, [selectedId]);

  useEffect(() => {
    engineRef.current?.setQuality(quality.level, quality.choice === "auto");
  }, [quality.level, quality.choice]);

  useEffect(() => {
    engineRef.current?.setTheme(theme);
  }, [theme]);

  return (
    <div
      ref={containerRef}
      data-office-canvas=""
      tabIndex={0}
      role="application"
      aria-label="3D office. Arrow keys or WASD move the view, plus and minus zoom, zero resets it."
      className="relative h-full w-full cursor-grab touch-none overflow-hidden select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      <div
        ref={labelsRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      />

      <ul
        aria-label="Agents in the office"
        className="absolute bottom-3 left-14 z-10 max-h-40 overflow-y-auto rounded-md border border-line bg-surface p-1 [&:not(:focus-within)]:sr-only"
      >
        {robots.map((robot) => (
          <li key={robot.id}>
            <button
              type="button"
              data-agent-select={robot.id}
              onClick={() => onSelect(robot.id)}
              className="w-full rounded px-2 py-1 text-left text-sm hover:bg-line/50"
            >
              {robot.name}: {robot.appearance.label}
            </button>
          </li>
        ))}
      </ul>

      <div className="absolute bottom-3 left-3 z-10 flex flex-col gap-1">
        <Button
          variant="secondary"
          size="icon"
          aria-label="Zoom in"
          onClick={() => engineRef.current?.zoomBy(0.8)}
        >
          <Plus aria-hidden="true" className="size-4" />
        </Button>
        <Button
          variant="secondary"
          size="icon"
          aria-label="Zoom out"
          onClick={() => engineRef.current?.zoomBy(1.25)}
        >
          <Minus aria-hidden="true" className="size-4" />
        </Button>
        <Button
          variant="secondary"
          size="icon"
          aria-label="Show the whole office"
          onClick={() => engineRef.current?.resetView()}
        >
          <ScanSearch aria-hidden="true" className="size-4" />
        </Button>
      </div>

      {showStats && stats ? (
        <p className="absolute right-3 bottom-3 z-10 rounded-md border border-line bg-surface px-2 py-1 font-mono text-xs">
          {stats.fps.toFixed(0)} fps · {stats.cpuMs.toFixed(1)} ms cpu ·{" "}
          {stats.calls} calls · {(stats.triangles / 1000).toFixed(0)}k tris ·{" "}
          {quality.level}
        </p>
      ) : null}
    </div>
  );
}
