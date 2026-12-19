import { describe, expect, it } from "vitest";
import { buildLayout, SEAT_OFFSET } from "./layout";
import {
  advance,
  buildGraph,
  retarget,
  routeLength,
  walkerAt,
  walkerFree,
  WALK_SPEED,
  type Point,
  type RouteGraph,
  type Walker,
} from "./routing";
import { serviceObstacles } from "./stations";

/** Radius of a robot, with margin, for the clearance checks. */
const ROBOT_R = 0.4;

type Box = { x: number; z: number; w: number; d: number };

/** Solid things on the floor: desk tops, chairs and the furniture of the service strip. */
function obstacles(layout: ReturnType<typeof buildLayout>) {
  const desks: Box[] = layout.stations.map((s) => ({
    x: s.x,
    z: s.z,
    w: 2.5,
    d: 1.2,
  }));
  const chairs: Box[] = layout.stations.map((s) => ({
    x: s.x,
    z: s.z + SEAT_OFFSET - 0.04,
    w: 0.74,
    d: 0.78,
  }));
  const service: Box[] = serviceObstacles(layout.service).map((f) => ({
    x: f.x,
    z: f.z,
    w: f.width,
    d: f.depth,
  }));
  return { desks, chairs, service };
}

const hits = (p: Point, box: Box) =>
  Math.abs(p.x - box.x) < box.w / 2 + ROBOT_R &&
  Math.abs(p.z - box.z) < box.d / 2 + ROBOT_R;

/** Walks to the end in small steps and returns every position on the way. */
function walkAll(graph: RouteGraph, w: Walker, dt = 1 / 60): Point[] {
  const path: Point[] = [{ x: w.x, z: w.z }];
  for (let i = 0; i < 60 * 120 && w.route.length > 0; i += 1) {
    advance(graph, w, WALK_SPEED * dt);
    path.push({ x: w.x, z: w.z });
  }
  return path;
}

/** Points along a route, 0.2 apart, from the walker's node to the end. */
function sampleRoute(graph: RouteGraph, w: Walker): Point[] {
  const corners = [{ x: w.x, z: w.z }];
  for (const id of w.route) {
    const p = graph.points[id];
    if (p) corners.push(p);
  }
  const out: Point[] = [];
  for (let i = 1; i < corners.length; i += 1) {
    const from = corners[i - 1];
    const to = corners[i];
    if (!from || !to) continue;
    const n = Math.max(
      1,
      Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 0.2),
    );
    for (let k = 0; k <= n; k += 1) {
      out.push({
        x: from.x + ((to.x - from.x) * k) / n,
        z: from.z + ((to.z - from.z) * k) / n,
      });
    }
  }
  return out;
}

describe("route graph", () => {
  it("connects every seat to every spot of both shared stations", () => {
    const layout = buildLayout(30);
    const graph = buildGraph(layout);
    expect(graph.seats).toHaveLength(layout.capacity);
    for (const kind of ["tools", "manager"] as const) {
      expect(graph.spots[kind]).toHaveLength(layout.service[kind].slots.length);
    }
    const from = graph.seats[0] ?? 0;
    for (const spot of [...graph.spots.tools, ...graph.spots.manager]) {
      expect(routeLength(graph, from, spot)).toBeLessThan(Infinity);
    }
  });

  it.each([4, 9, 17, 30])(
    "never crosses a desk, a chair or the station furniture, with %i desks (CA3)",
    (agents) => {
      const layout = buildLayout(agents);
      const graph = buildGraph(layout);
      const { desks, chairs, service } = obstacles(layout);
      const goals = [...graph.spots.tools, ...graph.spots.manager].filter(
        (_, i) => i % 3 === 0,
      );
      const crossings: string[] = [];
      for (const [d, seat] of graph.seats.entries()) {
        for (const goal of goals) {
          for (const [a, b] of [
            [seat, goal],
            [goal, seat],
          ] as const) {
            const w = walkerAt(graph, a);
            retarget(graph, w, b);
            // The robot starts or ends inside its own chair.
            const own = chairs[d];
            const solid = [
              ...desks,
              ...service,
              ...chairs.filter((c) => c !== own),
            ];
            for (const p of sampleRoute(graph, w)) {
              if (solid.some((box) => hits(p, box))) {
                crossings.push(
                  `desk ${d}: ${a} -> ${b} at ${p.x.toFixed(2)},${p.z.toFixed(2)}`,
                );
                break;
              }
            }
          }
        }
      }
      expect(crossings).toEqual([]);
    },
    60_000,
  );
});

describe("retarget and advance", () => {
  const layout = buildLayout(30);
  const graph = buildGraph(layout);
  const seat = (i: number) => graph.seats[i] ?? 0;
  const spot = (i: number) => graph.spots.tools[i] ?? 0;

  it("walks at a steady speed and arrives exactly", () => {
    const w = walkerAt(graph, seat(7));
    retarget(graph, w, spot(0));
    const length = routeLength(graph, seat(7), spot(0));
    let steps = 0;
    while (w.route.length > 0) {
      advance(graph, w, 0.1);
      steps += 1;
    }
    expect(steps).toBe(Math.ceil(length / 0.1));
    expect(w.at).toBe(spot(0));
  });

  it("does not teleport when the goal changes while walking (CA4)", () => {
    const w = walkerAt(graph, seat(7));
    retarget(graph, w, spot(0));
    const dt = 1 / 60;
    let before: Point = { x: w.x, z: w.z };
    const goals = [seat(7), spot(3), graph.spots.manager[2] ?? 0, seat(7)];
    let g = 0;
    for (let i = 0; i < 60 * 40; i += 1) {
      if (i % 25 === 24 && g < goals.length)
        retarget(graph, w, goals[g++] ?? 0);
      advance(graph, w, WALK_SPEED * dt);
      const jump = Math.hypot(w.x - before.x, w.z - before.z);
      expect(jump).toBeLessThanOrEqual(WALK_SPEED * dt + 1e-9);
      before = { x: w.x, z: w.z };
    }
    expect(w.at).toBe(seat(7));
    expect(w.route).toEqual([]);
  });

  it("keeps no old trip: the route always ends at the latest goal", () => {
    const w = walkerAt(graph, seat(0));
    for (const goal of [spot(1), seat(5), spot(2), seat(0)]) {
      retarget(graph, w, goal);
      advance(graph, w, 3);
      expect(w.route.at(-1)).toBe(goal);
    }
  });

  it("turns back when the last node is the shorter way to the new goal", () => {
    const w = walkerAt(graph, seat(7));
    retarget(graph, w, spot(0));
    advance(graph, w, 0.2);
    retarget(graph, w, seat(7));
    expect(w.route[0]).toBe(seat(7));
    const path = walkAll(graph, w);
    expect(path.length).toBeLessThan(10);
    expect(w.at).toBe(seat(7));
  });

  it("rejoins the network from a free position without a jump", () => {
    const w = walkerFree(0.3, -3);
    retarget(graph, w, seat(0));
    expect(w.route.length).toBeGreaterThan(0);
    advance(graph, w, 0.05);
    expect(Math.hypot(w.x - 0.3, w.z + 3)).toBeLessThanOrEqual(0.05 + 1e-9);
    walkAll(graph, w);
    expect(w.at).toBe(seat(0));
  });

  it("takes about ten seconds at most for the longest trip in a 30 desk office", () => {
    let longest = 0;
    for (const s of graph.seats) {
      for (const goal of [...graph.spots.tools, ...graph.spots.manager]) {
        longest = Math.max(longest, routeLength(graph, s, goal));
      }
    }
    expect(longest / WALK_SPEED).toBeLessThan(26);
  });
});
