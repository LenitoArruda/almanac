import type { Camera } from "three";
import type { OfficeLayout } from "../layout";
import type { MotionIntent } from "../motion";
import {
  REDUCED_EMPHASIS_SECONDS,
  MAX_ACTIVE_TRIPS,
  SPOT_WAIT_SECONDS,
  planTrip,
  startErrand,
  stepErrand,
  tripSpeed,
  TripQueue,
  type Errand,
  type Trip,
} from "../chain-walk";
import {
  advance,
  buildGraph,
  retarget,
  routeLength,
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
  /** The chain trip being walked now (spec 034), if any. */
  errand: Errand | null;
  /** Pace in scene units per second; faster on long chain trips. */
  speed: number;
  /** The errand just ended: the walk home is brisk too. */
  hurry: boolean;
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
  private clock = 0;
  /** Chain triggers waiting for their origin to be free (spec 034). */
  private readonly trips = new TripQueue();
  /** Reduced motion: who is highlighted, until when (scene seconds). */
  private readonly emphasis = new Map<string, number>();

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
      mover.errand = null;
      mover.rig.gesture = "none";
    }
    this.trips.clear();
    this.dirty = true;
  }

  /**
   * A chain trigger (spec 034): the person of the origin walks to the target and
   * back, or, with reduced motion, both are only highlighted for a moment.
   */
  walkTrip(trip: Trip): void {
    if (trip.originId === trip.targetId) return;
    if (this.reduced) {
      const until = this.clock + REDUCED_EMPHASIS_SECONDS;
      for (const id of [trip.originId, trip.targetId]) {
        if (this.movers.has(id)) this.emphasis.set(id, until);
      }
      return;
    }
    this.trips.push({ ...trip, at: this.clock });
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
    if (reduced) this.trips.clear();
    this.dirty = true;
  }

  /** The robot is gone (removed agent): no trip and no bubble left behind. */
  forget(id: string): void {
    const mover = this.movers.get(id);
    if (mover) {
      mover.rig.moving = false;
      mover.rig.steered = false;
      mover.rig.gesture = "none";
      mover.rig.emphasis = 0;
    }
    this.trips.forget(id);
    this.emphasis.delete(id);
    this.movers.delete(id);
    for (const kind of SHARED) this.spots[kind].delete(id);
    this.bubbles.remove(id);
  }

  step(dt: number, time: number): void {
    const graph = this.graph;
    const layout = this.layout;
    if (!graph || !layout) return;
    this.clock = time;
    this.sync(time);
    this.settle(time);
    this.runErrands(graph, time);
    if (this.dirty) this.plan(graph, layout);
    for (const mover of this.movers.values()) {
      const w = mover.walker;
      if (this.reduced) {
        mover.rig.moving = false;
        continue;
      }
      const moved = advance(graph, w, mover.speed * dt);
      if (!moved && w.route.length === 0 && !mover.errand)
        mover.speed = WALK_SPEED;
      mover.rig.root.position.set(w.x, 0, w.z);
      mover.rig.moving = moved;
      mover.rig.heading = moved
        ? w.heading
        : (this.errandHeading(mover) ?? this.restHeading(mover, layout));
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
        errand: null,
        speed: WALK_SPEED,
        hurry: false,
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
      if (mover.errand) goal = mover.errand.plan.stop;
      else if (mover.station !== "desk") {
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
      if (mover.hurry) {
        mover.hurry = false;
        const from = mover.walker.at ?? mover.walker.last;
        if (from !== null)
          mover.speed = tripSpeed(routeLength(graph, from, goal));
      }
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
    mover.errand = null;
    mover.rig.gesture = "none";
  }

  /** Walks the chain trips (spec 034): starts the waiting ones, steps the running ones. */
  private runErrands(graph: RouteGraph, time: number): void {
    for (const [id, until] of this.emphasis) {
      const mover = this.movers.get(id);
      if (mover) mover.rig.emphasis = until > time ? 1 : 0;
      if (until <= time) this.emphasis.delete(id);
    }
    if (this.reduced) return;
    this.trips.expire(time);
    const taken = new Set<number>();
    let active = 0;
    for (const mover of this.movers.values()) {
      const errand = mover.errand;
      if (!errand) continue;
      const arrived =
        mover.walker.route.length === 0 && mover.walker.at === errand.plan.stop;
      const gone = !this.movers.has(errand.trip.targetId);
      const phase = stepErrand(errand, arrived, gone, time);
      if (phase === "done") {
        mover.errand = null;
        mover.rig.gesture = "none";
        mover.hurry = true;
        this.dirty = true;
        continue;
      }
      mover.rig.gesture = phase === "gesture" ? errand.plan.gesture : "none";
      taken.add(errand.plan.stop);
      active += 1;
    }
    for (const trip of this.trips.heads()) {
      const origin = this.movers.get(trip.originId);
      const slot = this.deskSeat(trip.targetId);
      const seat = slot === undefined ? undefined : graph.seats[slot];
      if (!origin || !this.movers.has(trip.targetId) || seat === undefined) {
        this.trips.remove(trip);
        continue;
      }
      const w = origin.walker;
      // Busy with another walk: this one goes in right after it, from where it ends (CA5).
      if (origin.errand || w.route.length > 0 || w.at === null) continue;
      if (active >= MAX_ACTIVE_TRIPS) break;
      const patient = time - trip.at >= SPOT_WAIT_SECONDS;
      // Someone standing at the origin's own chair side blocks its way out.
      const boxedIn = (graph.adj[w.at] ?? []).some((e) => taken.has(e.to));
      if (boxedIn && !patient) continue;
      const plan = planTrip(
        graph,
        w.at,
        seat,
        trip.reaches,
        patient ? new Set() : taken,
      );
      if (!plan) continue;
      this.trips.remove(trip);
      origin.errand = startErrand(trip, plan);
      origin.speed = tripSpeed(routeLength(graph, w.at, plan.stop));
      taken.add(plan.stop);
      active += 1;
      this.dirty = true;
    }
  }

  /** While handing over (or being refused) a person faces the target's person. */
  private errandHeading(mover: Mover): number | null {
    const errand = mover.errand;
    if (!errand || errand.phase !== "gesture") return null;
    const target = this.movers.get(errand.trip.targetId)?.walker;
    if (!target) return null;
    const dx = target.x - mover.walker.x;
    const dz = target.z - mover.walker.z;
    return Math.hypot(dx, dz) > 0.05 ? Math.atan2(dx, dz) : null;
  }

  /** The way a robot faces when it stands still: towards its desk, or the station's furniture. */
  private restHeading(mover: Mover, layout: OfficeLayout): number {
    if (mover.station === "desk") return 0;
    if (mover.spot !== null) return layout.service[mover.station].facing;
    return mover.rig.heading;
  }
}
