import { Group, Vector3, type Mesh } from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChainPulseTracker, PulseFeed } from "../chain";
import { ChainLines } from "./chain-lines";
import type { OfficeEngine } from "./engine";

/** The scene graph part of ChainLines runs without WebGL, against a stub engine. */
function setup(reduced = false) {
  const overlay = new Group();
  const hooks = new Set<() => void>();
  const positions = new Map<string, Vector3>([
    ["a", new Vector3(0, 0, 0)],
    ["b", new Vector3(4, 0, 0)],
    ["c", new Vector3(4, 0, 4)],
  ]);
  vi.stubGlobal(
    "matchMedia",
    (query: string) =>
      ({ matches: reduced && query.includes("reduce") }) as MediaQueryList,
  );
  const engine = {
    layers: { overlay },
    addFrameHook: (hook: () => void) => {
      hooks.add(hook);
      return () => hooks.delete(hook);
    },
    robotPosition: (id: string) => positions.get(id)?.clone() ?? null,
  } as unknown as OfficeEngine;
  const feed = new PulseFeed();
  const lines = new ChainLines(engine, feed, "light");
  const tick = () => hooks.forEach((hook) => hook());
  const meshes = () =>
    (overlay.children[0]!.children as Mesh[]).filter(
      (child) => child.geometry.type === "BufferGeometry",
    );
  return { overlay, hooks, feed, lines, tick, meshes };
}

const link = (a: string, b: string) => ({
  id: `${a}>${b}`,
  originId: a,
  targetId: b,
});

describe("ChainLines (spec 029)", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("keeps exactly one visible ribbon per link as links change (CA1, CA2)", () => {
    const { lines, tick, meshes } = setup();
    lines.setLinks([link("a", "b"), link("b", "c")]);
    tick();
    expect(meshes().filter((m) => m.visible)).toHaveLength(2);
    lines.setLinks([link("b", "c")]);
    tick();
    expect(meshes()).toHaveLength(1);
    lines.setLinks([]);
    expect(meshes()).toHaveLength(0);
  });

  it("hides the ribbon of a link whose robot is not in the scene", () => {
    const { lines, tick, meshes } = setup();
    lines.setLinks([link("a", "ghost")]);
    tick();
    expect(meshes()[0]!.visible).toBe(false);
  });

  it("runs a pulse to the end, then removes its marks, and releases everything on dispose", () => {
    const { lines, feed, tick, hooks, overlay } = setup();
    lines.setLinks([link("a", "b")]);
    const pulse = new ChainPulseTracker().accept(
      {
        type: "chain.triggered",
        agentId: "a",
        targetAgentId: "b",
        outcome: "accepted",
        reason: null,
        depth: 1,
        seq: 1,
        at: new Date().toISOString(),
      },
      Date.now(),
    )!;
    feed.emit(pulse);
    vi.advanceTimersByTime(300);
    tick();
    const group = overlay.children[0]!;
    const head = group.children[0]!;
    expect(head.visible).toBe(true);
    vi.advanceTimersByTime(5000);
    tick();
    expect(head.visible).toBe(false);
    lines.dispose();
    expect(hooks.size).toBe(0);
    expect(overlay.children).toHaveLength(0);
  });

  it("draws no moving head under reduced motion (CA6)", () => {
    const { lines, feed, tick, overlay } = setup(true);
    lines.setLinks([link("a", "b")]);
    feed.emit({
      id: 1,
      originId: "a",
      targetId: "b",
      reaches: true,
      startedAt: Date.now(),
    });
    vi.advanceTimersByTime(300);
    tick();
    expect(overlay.children[0]!.children[0]!.visible).toBe(false);
  });
});
