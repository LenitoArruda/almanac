import { describe, expect, it } from "vitest";
import {
  HAND_OVER_SECONDS,
  MAX_TRIP_SECONDS,
  MAX_TRIP_SPEED,
  REFUSE_GAP,
  REFUSE_SECONDS,
  STALE_SECONDS,
  planTrip,
  startErrand,
  stepErrand,
  tripOf,
  tripSpeed,
  TripQueue,
  type Trip,
} from "./chain-walk";
import { buildLayout } from "./layout";
import {
  advance,
  buildGraph,
  retarget,
  routeLength,
  walkerAt,
  WALK_SPEED,
} from "./routing";

const layout = buildLayout(30);
const graph = buildGraph(layout);
const seat = (n: number) => graph.seats[n] as number;
const trip = (o: string, t: string, reaches = true, at = 0): Trip => ({
  originId: o,
  targetId: t,
  reaches,
  at,
});
const NONE = new Set<number>();

describe("tripOf", () => {
  it("copies who triggers whom and whether it got there", () => {
    const t = tripOf(
      { id: 1, originId: "a", targetId: "b", reaches: false, startedAt: 5 },
      2,
    );
    expect(t).toEqual({
      originId: "a",
      targetId: "b",
      reaches: false,
      at: 2,
    });
  });
});

describe("tripSpeed (decision 1)", () => {
  it("keeps the usual pace on short routes and speeds up long ones", () => {
    expect(tripSpeed(10)).toBe(WALK_SPEED);
    expect(tripSpeed(0)).toBe(WALK_SPEED);
    expect(tripSpeed(48)).toBeCloseTo(48 / MAX_TRIP_SECONDS);
    expect(tripSpeed(500)).toBe(MAX_TRIP_SPEED);
  });

  it("the longest trip of a full office takes at most the limit (or the cap allows)", () => {
    const longest = routeLength(graph, seat(0), seat(29));
    expect(longest / tripSpeed(longest)).toBeLessThanOrEqual(
      MAX_TRIP_SECONDS + 1e-6,
    );
  });
});

describe("planTrip", () => {
  it("accepted: stops beside the target's chair, on the aisle (CA1)", () => {
    const plan = planTrip(graph, seat(0), seat(7), true, NONE);
    expect(plan?.gesture).toBe("hand-over");
    expect(plan?.stop).toBe(plan?.side);
    const near = graph.adj[seat(7)]?.map((e) => e.to) ?? [];
    expect(near).toContain(plan?.stop);
    expect(plan?.stop).not.toBe(seat(7));
  });

  it("picks the nearer side of the chair", () => {
    const plan = planTrip(graph, seat(0), seat(2), true, NONE);
    const sides = (graph.adj[seat(2)] ?? []).map((e) => e.to);
    const costs = sides.map((n) => routeLength(graph, seat(0), n));
    expect(routeLength(graph, seat(0), plan?.stop ?? -1)).toBe(
      Math.min(...costs),
    );
  });

  it("takes the other side when one is taken, and waits when both are", () => {
    const sides = (graph.adj[seat(7)] ?? []).map((e) => e.to);
    const first = planTrip(graph, seat(0), seat(7), true, NONE);
    const second = planTrip(
      graph,
      seat(0),
      seat(7),
      true,
      new Set([first?.stop ?? -1]),
    );
    expect(second?.stop).toBeDefined();
    expect(second?.stop).not.toBe(first?.stop);
    expect(planTrip(graph, seat(0), seat(7), true, new Set(sides))).toBeNull();
  });

  it("refused: stops short of the chair, about the gap away (CA3)", () => {
    const plan = planTrip(graph, seat(0), seat(29), false, NONE);
    expect(plan?.gesture).toBe("refuse");
    expect(plan?.stop).not.toBe(plan?.side);
    const gap = routeLength(graph, plan?.stop ?? -1, plan?.side ?? -1);
    expect(gap).toBeGreaterThanOrEqual(REFUSE_GAP);
    expect(gap).toBeLessThan(REFUSE_GAP + 5);
    // and it is on the way, so it never leaves the corridors
    expect(
      routeLength(graph, seat(0), plan?.stop ?? -1) +
        routeLength(graph, plan?.stop ?? -1, plan?.side ?? -1),
    ).toBeCloseTo(routeLength(graph, seat(0), plan?.side ?? -1));
  });

  it("refused towards a neighbour still goes somewhere on the route", () => {
    const plan = planTrip(graph, seat(0), seat(1), false, NONE);
    expect(plan?.gesture).toBe("refuse");
    expect(plan?.stop).toBeGreaterThanOrEqual(0);
  });
});

/** Runs the walker through a whole errand like the motion system does. */
function simulate(from: number, target: number, reaches: boolean) {
  const w = walkerAt(graph, seat(from), 0);
  const plan = planTrip(graph, seat(from), seat(target), reaches, NONE);
  if (!plan) throw new Error("no plan");
  const errand = startErrand(trip("a", "b", reaches), plan);
  retarget(graph, w, plan.stop);
  const speed = tripSpeed(routeLength(graph, seat(from), plan.stop));
  const dt = 1 / 30;
  let now = 0;
  const phases: string[] = [];
  let outDone = -1;
  for (let i = 0; i < 30 * 60; i += 1) {
    advance(graph, w, speed * dt);
    now += dt;
    const arrived = w.route.length === 0 && w.at === plan.stop;
    const phase = stepErrand(errand, arrived, false, now);
    if (phases[phases.length - 1] !== phase) phases.push(phase);
    if (phase === "gesture" && outDone < 0) outDone = now;
    if (phase === "done") break;
  }
  return { w, phases, outDone, end: now, plan, errand };
}

describe("stepErrand", () => {
  it("walks out, makes the gesture, then is done (CA1)", () => {
    const run = simulate(0, 7, true);
    expect(run.phases).toEqual(["out", "gesture", "done"]);
    expect(run.end - run.outDone).toBeCloseTo(HAND_OVER_SECONDS, 1);
  });

  it("is refused for a little longer", () => {
    const run = simulate(0, 7, false);
    expect(run.end - run.outDone).toBeCloseTo(REFUSE_SECONDS, 1);
  });

  it("the outbound walk fits the time limit across the whole office", () => {
    const run = simulate(0, 29, true);
    expect(run.outDone).toBeLessThanOrEqual(MAX_TRIP_SECONDS + 0.2);
  });

  it("with the target gone the trip ends without a gesture (CA6)", () => {
    const plan = planTrip(graph, seat(0), seat(7), true, NONE);
    if (!plan) throw new Error("no plan");
    const errand = startErrand(trip("a", "b"), plan);
    expect(stepErrand(errand, false, true, 1)).toBe("done");
  });

  it("with the target gone during the gesture it also ends (CA6)", () => {
    const plan = planTrip(graph, seat(0), seat(7), true, NONE);
    if (!plan) throw new Error("no plan");
    const errand = startErrand(trip("a", "b"), plan);
    expect(stepErrand(errand, true, false, 1)).toBe("gesture");
    expect(stepErrand(errand, true, true, 1.1)).toBe("done");
  });

  it("and the way home leaves from where it stands, without a jump (CA5)", () => {
    const run = simulate(3, 20, true);
    const before = { x: run.w.x, z: run.w.z };
    retarget(graph, run.w, seat(3));
    advance(graph, run.w, 0.01);
    expect(Math.hypot(run.w.x - before.x, run.w.z - before.z)).toBeLessThan(
      0.02,
    );
  });
});

describe("TripQueue", () => {
  it("serves one trip per origin, in order of arrival (CA4)", () => {
    const q = new TripQueue();
    q.push(trip("a", "b"));
    q.push(trip("b", "c"));
    q.push(trip("a", "c"));
    expect(q.heads().map((t) => `${t.originId}>${t.targetId}`)).toEqual([
      "a>b",
      "b>c",
    ]);
    const first = q.heads()[0];
    if (first) q.remove(first);
    expect(q.heads().map((t) => `${t.originId}>${t.targetId}`)).toEqual([
      "b>c",
      "a>c",
    ]);
  });

  it("forgets whatever involves a removed agent (CA6)", () => {
    const q = new TripQueue();
    q.push(trip("a", "b"));
    q.push(trip("c", "a"));
    q.push(trip("c", "d"));
    q.forget("a");
    expect(q.size).toBe(1);
  });

  it("drops trips that waited too long and clears on demand", () => {
    const q = new TripQueue();
    q.push(trip("a", "b", true, 0));
    q.push(trip("c", "d", true, STALE_SECONDS - 1));
    q.expire(STALE_SECONDS + 1);
    expect(q.heads().map((t) => t.originId)).toEqual(["c"]);
    q.clear();
    expect(q.size).toBe(0);
  });
});

describe("a chain A to B to C (CA4)", () => {
  it("each person stops at its own spot, never the same one", () => {
    const taken = new Set<number>();
    const a = planTrip(graph, seat(0), seat(1), true, taken);
    taken.add(a?.stop ?? -1);
    const b = planTrip(graph, seat(1), seat(2), true, taken);
    taken.add(b?.stop ?? -1);
    const c = planTrip(graph, seat(5), seat(1), true, taken);
    expect(new Set([a?.stop, b?.stop, c?.stop]).size).toBe(3);
  });
});
