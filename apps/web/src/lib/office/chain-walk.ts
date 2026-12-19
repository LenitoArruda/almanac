import type { ChainPulse } from "./chain";
import {
  routeBetween,
  routeLength,
  WALK_SPEED,
  type RouteGraph,
} from "./routing";

/**
 * The walk of a chain trigger (spec 034), pure: no Three.js. When an agent
 * triggers another, the person of the origin walks along the corridors (spec 028)
 * to the side of the target's seat, hands the task over (or is refused), and
 * walks home. Everything that can be decided without a canvas lives here: where
 * to stop, how fast to walk, what to do on arrival and when to wait.
 */

export type TripGesture = "hand-over" | "refuse";

export type Trip = {
  originId: string;
  targetId: string;
  /** `false`: refused, the person stops short and shakes a hand "no". */
  reaches: boolean;
  /** Scene seconds when the trigger arrived. */
  at: number;
};

export function tripOf(pulse: ChainPulse, now: number): Trip {
  return {
    originId: pulse.originId,
    targetId: pulse.targetId,
    reaches: pulse.reaches,
    at: now,
  };
}

/** The longest an outbound walk takes (decision 1 of the spec): longer routes are walked faster. */
export const MAX_TRIP_SECONDS = 14;
/** Fastest pace (scene units per second); a light jog, only for long routes. */
export const MAX_TRIP_SPEED = 4;
/** Seconds spent handing the task over, or being refused. */
export const HAND_OVER_SECONDS = 1.4;
export const REFUSE_SECONDS = 1.6;
/** People walking for chain triggers at once; the rest wait their turn. */
export const MAX_ACTIVE_TRIPS = 6;
/** A trip blocked by someone standing at its spot goes anyway after this long. */
export const SPOT_WAIT_SECONDS = 4;
/** A trip that could not start in this long is dropped: the state is already on screen. */
export const STALE_SECONDS = 20;
/** A refused person stops at least this far (route units) before the target's seat. */
export const REFUSE_GAP = 2.4;
/** How long reduced motion highlights the origin and the target. */
export const REDUCED_EMPHASIS_SECONDS = 1.2;

/** Walking pace for a route of `length`: the usual pace, faster when it would take too long. */
export function tripSpeed(length: number): number {
  if (!Number.isFinite(length) || length <= 0) return WALK_SPEED;
  return Math.min(
    MAX_TRIP_SPEED,
    Math.max(WALK_SPEED, length / MAX_TRIP_SECONDS),
  );
}

export type TripPlan = {
  /** The node to walk to and stand at. */
  stop: number;
  gesture: TripGesture;
  /** The node it stands next to, if it came all the way (the target's side of the desk). */
  side: number;
};

/**
 * Where the trip ends. The person stands beside the target's chair, on the aisle
 * side that is nearer and not already taken by someone else (`taken`); `null` when
 * both sides are taken (the trip waits). A refused trip stops `REFUSE_GAP` short.
 */
export function planTrip(
  graph: RouteGraph,
  from: number,
  targetSeat: number,
  reaches: boolean,
  taken: ReadonlySet<number>,
): TripPlan | null {
  const sides = (graph.adj[targetSeat] ?? [])
    .map((edge) => edge.to)
    .filter((node) => graph.transit[node] !== false);
  const free = sides
    .filter((node) => !taken.has(node))
    .sort((a, b) => routeLength(graph, from, a) - routeLength(graph, from, b));
  const side = free[0];
  if (side === undefined) return null;
  if (reaches) return { stop: side, gesture: "hand-over", side };
  const route = routeBetween(graph, from, side);
  let stop = side;
  let left = 0;
  for (let i = route.length - 1; i > 0; i -= 1) {
    const a = graph.points[route[i] ?? -1];
    const b = graph.points[route[i - 1] ?? -1];
    if (!a || !b) break;
    left += Math.hypot(a.x - b.x, a.z - b.z);
    const node = route[i - 1];
    if (node === undefined) break;
    stop = node;
    if (left >= REFUSE_GAP) break;
  }
  return { stop, gesture: "refuse", side };
}

export type ErrandPhase = "out" | "gesture";

/** A trip being walked. */
export type Errand = {
  trip: Trip;
  plan: TripPlan;
  phase: ErrandPhase;
  /** Scene seconds when the gesture ends (set when it starts). */
  until: number;
};

export function startErrand(trip: Trip, plan: TripPlan): Errand {
  return { trip, plan, phase: "out", until: 0 };
}

export const gestureSeconds = (gesture: TripGesture) =>
  gesture === "hand-over" ? HAND_OVER_SECONDS : REFUSE_SECONDS;

/**
 * One step of a trip. `arrived`: the person stands at the stop. `targetGone`: the
 * target left the office, so there is no one to hand it to. Returns `"done"` when
 * the person should go home.
 */
export function stepErrand(
  errand: Errand,
  arrived: boolean,
  targetGone: boolean,
  now: number,
): "out" | "gesture" | "done" {
  if (errand.phase === "out") {
    if (targetGone) return "done";
    if (!arrived) return "out";
    errand.phase = "gesture";
    errand.until = now + gestureSeconds(errand.plan.gesture);
    return "gesture";
  }
  return now >= errand.until || targetGone ? "done" : "gesture";
}

/** What waits to be walked: first come, first served, one at a time per origin. */
export class TripQueue {
  private trips: Trip[] = [];

  push(trip: Trip): void {
    this.trips.push(trip);
  }

  /** Removes whatever involves `id` (the agent was removed). */
  forget(id: string): void {
    this.trips = this.trips.filter(
      (t) => t.originId !== id && t.targetId !== id,
    );
  }

  /** Drops the trips that waited too long. */
  expire(now: number): void {
    this.trips = this.trips.filter((t) => now - t.at < STALE_SECONDS);
  }

  /** The first waiting trip of each origin, in arrival order. */
  heads(): Trip[] {
    const seen = new Set<string>();
    const heads: Trip[] = [];
    for (const trip of this.trips) {
      if (seen.has(trip.originId)) continue;
      seen.add(trip.originId);
      heads.push(trip);
    }
    return heads;
  }

  remove(trip: Trip): void {
    this.trips = this.trips.filter((t) => t !== trip);
  }

  clear(): void {
    this.trips = [];
  }

  get size(): number {
    return this.trips.length;
  }
}
