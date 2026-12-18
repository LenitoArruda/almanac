import type { Camera } from "three";
import type { OfficeLayout } from "../layout";
import type { MotionIntent } from "../motion";
import {
  advance,
  buildGraph,
  retarget,
  walkerAt,
  walkerFree,
  WALK_SPEED,
  type RouteGraph,
  type Walker,
} from "../routing";
import { assignSpots, settleStation, type StationWish } from "../stations";
import { SpeechBubbles } from "./speech-bubble";
import type { PersonRig } from "./person-rig";

/** What the system remembers about one robot; the rig itself can be rebuilt (quality change). */
type Mover = {
  rig: PersonRig;
  walker: Walker;
  /** The station the robot is at, or walking to. */
  station: StationWish;
  /** Since when (scene seconds) it has wanted what it wants now. */
  wishSince: number;
  wish: StationWish;
  /** The graph node it is walking to. */
  goal: number;
  /** The spot of its station, once it has one. */
  spot: number | null;
};

const SHARED = ["tools", "manager"] as const;

/**
 * Moves the robots between the desk, the tools station and the manager desk and
 * keeps their speech bubbles (spec 028). The decisions come from pure modules
 * (`stations`, `routing`, `speech`); this class only connects them to the rigs
 * and to the clock. Without motion (`prefers-reduced-motion`) every robot stays
 * at its desk and only the state indicator and the bubble change.
 */
export class MotionSystem {
  readonly bubbles: SpeechBubbles;
  private graph: RouteGraph | null = null;
  private layout: OfficeLayout | null = null;
  private intents: ReadonlyMap<string, MotionIntent> = new Map();
  private readonly movers = new Map<string, Mover>();
  private spots: Record<"tools" | "manager", Map<string, number>> = {
    tools: new Map(),
    manager: new Map(),
  };
  private reduced = false;
  private dirty = true;

  constructor(
    private readonly rigs: ReadonlyMap<string, PersonRig>,
    labels: HTMLElement,
    private readonly deskSeat: (id: string) => number | undefined,
  ) {
    this.bubbles = new SpeechBubbles(labels);
  }

  setLayout(layout: OfficeLayout): void {
    this.layout = layout;
    this.graph = buildGraph(layout);
    // The office was rebuilt: spots changed, and every robot is off the old network.
    this.spots = { tools: new Map(), manager: new Map() };
    for (const mover of this.movers.values()) {
      const w = mover.walker;
      mover.walker = walkerFree(w.x, w.z, w.heading);
      mover.goal = -1;
      mover.spot = null;
    }
    this.dirty = true;
  }

  setIntents(intents: ReadonlyMap<string, MotionIntent>): void {
    this.intents = intents;
    for (const [id, intent] of intents) {
      if (this.rigs.has(id)) this.bubbles.set(id, intent.bubble);
    }
    this.dirty = true;
  }

  setReduced(reduced: boolean): void {
    if (reduced === this.reduced) return;
    this.reduced = reduced;
    for (const [id, mover] of this.movers) {
      mover.rig.reduced = reduced;
      if (reduced) this.snapToDesk(id, mover);
    }
    this.dirty = true;
  }

  /** The robot is gone (removed agent): no trip and no bubble left behind. */
  forget(id: string): void {
    const mover = this.movers.get(id);
    if (mover) {
      mover.rig.moving = false;
      mover.rig.steered = false;
    }
    this.movers.delete(id);
    for (const kind of SHARED) this.spots[kind].delete(id);
    this.bubbles.remove(id);
  }

  step(dt: number, time: number): void {
    const graph = this.graph;
    const layout = this.layout;
    if (!graph || !layout) return;
    this.sync(time);
    this.settle(time);
    if (this.dirty) this.plan(graph, layout);
    for (const mover of this.movers.values()) {
      const w = mover.walker;
      if (this.reduced) {
        mover.rig.moving = false;
        continue;
      }
      const moved = advance(graph, w, WALK_SPEED * dt);
      mover.rig.root.position.set(w.x, 0, w.z);
      mover.rig.moving = moved;
      mover.rig.heading = moved ? w.heading : this.restHeading(mover, layout);
    }
  }

  placeBubbles(
    camera: Camera,
    width: number,
    height: number,
    scale: number,
  ): void {
    this.bubbles.update(this.rigs, camera, width, height, scale);
  }

  dispose(): void {
    this.bubbles.dispose();
    this.movers.clear();
  }

  // ---- internals ----------------------------------------------------------

  /** Creates a mover for each new rig and replaces the ones whose rig was rebuilt. */
  private sync(time: number): void {
    const graph = this.graph;
    if (!graph) return;
    for (const [id, rig] of this.rigs) {
      if (rig.isLeaving) continue;
      const known = this.movers.get(id);
      if (known?.rig === rig) continue;
      if (known) {
        // The rig was rebuilt (quality change): the robot stays where it was.
        known.rig = rig;
        rig.steered = true;
        rig.reduced = this.reduced;
        rig.heading = known.walker.heading;
        rig.root.position.set(known.walker.x, 0, known.walker.z);
        continue;
      }
      const slot = this.deskSeat(id);
      const seat = slot === undefined ? undefined : graph.seats[slot];
      if (seat === undefined) continue;
      rig.steered = true;
      rig.reduced = this.reduced;
      const walker = walkerAt(graph, seat, 0);
      rig.root.position.set(walker.x, 0, walker.z);
      rig.heading = 0;
      this.movers.set(id, {
        rig,
        walker,
        station: "desk",
        wish: "desk",
        wishSince: time,
        goal: seat,
        spot: null,
      });
      this.bubbles.set(id, this.intents.get(id)?.bubble ?? null);
      this.dirty = true;
    }
    for (const [id, mover] of [...this.movers]) {
      if (this.rigs.get(id) !== mover.rig || mover.rig.isLeaving)
        this.forget(id);
    }
  }

  /** Decides, for each robot, whether its station changes (with the linger before going home). */
  private settle(time: number): void {
    for (const [id, mover] of this.movers) {
      const intent = this.intents.get(id);
      const wish: StationWish =
        this.reduced || !intent ? "desk" : intent.station;
      if (wish !== mover.wish) {
        mover.wish = wish;
        mover.wishSince = time;
      }
      const station = settleStation({
        current: mover.station,
        wish,
        wishSince: mover.wishSince,
        now: time,
        midRun: intent?.midRun ?? false,
      });
      if (station !== mover.station) {
        mover.station = station;
        this.dirty = true;
      }
    }
  }

  /** Hands out spots and points every robot whose goal changed at its new one. */
  private plan(graph: RouteGraph, layout: OfficeLayout): void {
    this.dirty = false;
    for (const kind of SHARED) {
      const wanting = [...this.movers]
        .filter(([, m]) => m.station === kind)
        .map(([id]) => id);
      this.spots[kind] = assignSpots(
        this.spots[kind],
        wanting,
        layout.service[kind].slots.length,
      );
    }
    for (const [id, mover] of this.movers) {
      let goal: number | undefined;
      mover.spot = null;
      if (mover.station !== "desk") {
        const spot = this.spots[mover.station].get(id);
        if (spot !== undefined) {
          mover.spot = spot;
          goal = graph.spots[mover.station][spot];
        }
        // No free spot: it waits at its desk until one frees up (CA3).
      }
      if (goal === undefined) {
        const slot = this.deskSeat(id);
        goal = slot === undefined ? undefined : graph.seats[slot];
      }
      if (goal === undefined || goal === mover.goal) continue;
      mover.goal = goal;
      retarget(graph, mover.walker, goal);
    }
  }

  private snapToDesk(id: string, mover: Mover): void {
    const graph = this.graph;
    if (!graph) return;
    const slot = this.deskSeat(id);
    const seat = slot === undefined ? undefined : graph.seats[slot];
    if (seat === undefined) return;
    mover.walker = walkerAt(graph, seat, 0);
    mover.rig.root.position.set(mover.walker.x, 0, mover.walker.z);
    mover.rig.heading = 0;
    mover.rig.moving = false;
    mover.station = "desk";
    mover.goal = seat;
    mover.spot = null;
  }

  /** The way a robot faces when it stands still: towards its desk, or the station's furniture. */
  private restHeading(mover: Mover, layout: OfficeLayout): number {
    if (mover.station === "desk") return 0;
    if (mover.spot !== null) return layout.service[mover.station].facing;
    return mover.rig.heading;
  }
}
