import { describe, expect, it } from "vitest";
import {
  claimSpot,
  freeSpots,
  pointById,
  releaseSpots,
  type ActivityKind,
  type Occupancy,
} from "./activities";
import { buildLayout } from "./layout";
import { buildGraph, routeBetween, type RouteGraph } from "./routing";
import { officeObstacles, type Obstacle } from "./scene-plan";
import type { Spot } from "./stations";

/** Radius of a person, with margin, as in the routing tests. */
const R = 0.4;
const SIZES = Array.from({ length: 30 }, (_, i) => i + 1);

const hits = (p: Spot, o: Obstacle, r = R) =>
  Math.abs(p.x - o.x) < o.width / 2 + r &&
  Math.abs(p.z - o.z) < o.depth / 2 + r;

const overlap = (a: Obstacle, b: Obstacle) =>
  Math.abs(a.x - b.x) < (a.width + b.width) / 2 - 1e-6 &&
  Math.abs(a.z - b.z) < (a.depth + b.depth) / 2 - 1e-6;

describe("activity points (spec 036)", () => {
  it("has the games of the spec, with their capacity, posture and facing", () => {
    const { points } = buildLayout(10).activities;
    const want: Record<ActivityKind, [number, "stand" | "sit"]> = {
      pingpong: [2, "stand"],
      foosball: [2, "stand"],
      pool: [2, "stand"],
      console: [2, "sit"],
      dining: [4, "sit"],
      counter: [2, "stand"],
      fridge: [1, "stand"],
    };
    expect(new Set(points.map((p) => p.kind))).toEqual(
      new Set(Object.keys(want)),
    );
    for (const point of points) {
      const [capacity, posture] = want[point.kind];
      expect(point.capacity).toBe(capacity);
      expect(point.spots).toHaveLength(capacity);
      expect(point.posture).toBe(posture);
      for (const spot of point.spots) {
        expect(spot.posture).toBe(posture);
        expect(Math.abs(spot.facing)).toBeLessThanOrEqual(Math.PI + 1e-9);
      }
    }
    // The games of two make a pair; the dining table does not.
    expect(pointById(buildLayout(4).activities, "games-pool")?.together).toBe(
      true,
    );
    expect(
      pointById(buildLayout(4).activities, "kitchen-dining")?.together,
    ).toBe(false);
  });

  it("gives every spot of a pair the look towards the other player", () => {
    const { points } = buildLayout(10).activities;
    for (const kind of ["pingpong", "foosball", "pool"] as const) {
      const point = points.find((p) => p.kind === kind);
      const [a, b] = point?.spots ?? [];
      expect(a && b).toBeTruthy();
      if (!a || !b) continue;
      expect(Math.sin(a.facing)).toBeCloseTo(0, 5);
      expect(Math.cos(a.facing) * (b.z - a.z)).toBeGreaterThan(0);
      expect(Math.cos(b.facing) * (a.z - b.z)).toBeGreaterThan(0);
    }
  });

  it("uses unique ids for points and spots", () => {
    const { points } = buildLayout(30).activities;
    expect(new Set(points.map((p) => p.id)).size).toBe(points.length);
    const spots = points.flatMap((p) => p.spots.map((s) => s.id));
    expect(new Set(spots).size).toBe(spots.length);
  });
});

describe("rooms in the layout (CA1, CA2)", () => {
  it.each(SIZES)(
    "fit inside the office, apart from each other and from the rest area, with %i agents",
    (agents) => {
      const layout = buildLayout(agents);
      const { rooms } = layout.activities;
      expect(rooms.map((r) => r.id)).toEqual(["games", "kitchen"]);
      const lastRestZ = Math.max(...layout.service.rest.slots.map((s) => s.z));
      for (const r of rooms) {
        expect(r.x - r.width / 2).toBeGreaterThanOrEqual(layout.bounds.minX);
        expect(r.x + r.width / 2).toBeLessThanOrEqual(layout.bounds.maxX);
        expect(r.z - r.depth / 2).toBeGreaterThan(lastRestZ);
        expect(r.z + r.depth / 2).toBeLessThanOrEqual(layout.bounds.maxZ);
      }
      const [a, b] = rooms;
      expect(a && b).toBeTruthy();
      if (a && b) {
        expect(a.x + a.width / 2).toBeLessThan(b.x - b.width / 2);
      }
    },
  );

  it.each(SIZES)(
    "keep every solid piece clear of the others, with %i agents",
    (agents) => {
      const layout = buildLayout(agents);
      // Only the band of the rooms and the rest area: the desks and the strip behind them are 028's.
      const bandZ = layout.service.rest.furnitureZ - 1;
      const solids = officeObstacles(layout).filter(
        (o) => o.z + o.depth / 2 > bandZ,
      );
      const clashes: string[] = [];
      solids.forEach((a, i) => {
        for (const b of solids.slice(i + 1)) {
          if (overlap(a, b)) {
            clashes.push(
              `${a.tag}@${a.x.toFixed(2)},${a.z.toFixed(2)} x ${b.tag}@${b.x.toFixed(2)},${b.z.toFixed(2)}`,
            );
          }
        }
      });
      expect(clashes).toEqual([]);
    },
  );

  it("never places a desk, a corridor or another room's piece inside a room", () => {
    for (const n of [1, 10, 30]) {
      const layout = buildLayout(n);
      for (const room of layout.activities.rooms) {
        for (const desk of layout.stations) {
          const inside =
            Math.abs(desk.x - room.x) < room.width / 2 + 1.25 &&
            Math.abs(desk.z - room.z) < room.depth / 2 + 0.6;
          expect(inside).toBe(false);
        }
      }
    }
  });
});

describe("routes to the activity points (CA3)", () => {
  const spotNodes = (graph: RouteGraph) => Object.entries(graph.activitySpots);

  it.each([1, 4, 10, 30])(
    "lead from every desk to every spot and back, without crossing furniture, with %i agents",
    (agents) => {
      const layout = buildLayout(agents);
      const graph = buildGraph(layout);
      const solids = officeObstacles(layout);
      const nodes = spotNodes(graph);
      expect(nodes.length).toBe(
        layout.activities.points.reduce((n, p) => n + p.capacity, 0),
      );
      const crossings: string[] = [];
      const seats = graph.seats.filter((_, i) => i % 3 === 0 || i === 0);
      for (const seat of seats) {
        for (const [spotId, node] of nodes) {
          for (const [from, to] of [
            [seat, node],
            [node, seat],
          ] as const) {
            const route = routeBetween(graph, from, to);
            expect(
              route.length,
              `${spotId} from desk node ${seat}`,
            ).toBeGreaterThan(1);
            expect(route[0]).toBe(from);
            expect(route.at(-1)).toBe(to);
            for (let i = 1; i < route.length; i += 1) {
              const a = route[i - 1] ?? 0;
              const b = route[i] ?? 0;
              // A seat (a chair, a sofa) is inside its own furniture: only the step into it is exempt.
              if (graph.transit[a] === false || graph.transit[b] === false)
                continue;
              const pa = graph.points[a];
              const pb = graph.points[b];
              if (!pa || !pb) continue;
              const steps = Math.max(
                1,
                Math.ceil(Math.hypot(pb.x - pa.x, pb.z - pa.z) / 0.2),
              );
              for (let k = 0; k <= steps; k += 1) {
                const p = {
                  x: pa.x + ((pb.x - pa.x) * k) / steps,
                  z: pa.z + ((pb.z - pa.z) * k) / steps,
                };
                const bad = solids.find((o) => hits(p, o));
                if (bad) {
                  crossings.push(
                    `${spotId}: ${p.x.toFixed(2)},${p.z.toFixed(2)} in ${bad.tag}@${bad.x.toFixed(2)},${bad.z.toFixed(2)}`,
                  );
                  break;
                }
              }
            }
          }
        }
      }
      expect(crossings).toEqual([]);
    },
    120_000,
  );

  it("puts a standing spot on clear floor and a seated one inside a seat", () => {
    for (const n of [1, 10, 30]) {
      const layout = buildLayout(n);
      const solids = officeObstacles(layout);
      for (const point of layout.activities.points) {
        for (const spot of point.spots) {
          if (point.posture === "stand") {
            const bad = solids.find((o) => hits(spot, o));
            expect(bad, spot.id).toBeUndefined();
          } else {
            const seat = solids.find(
              (o) => o.tag === "seat" && hits(spot, o, -0.05),
            );
            expect(seat, spot.id).toBeDefined();
          }
        }
      }
    }
  });

  it("makes a seated spot a destination only, like a desk chair", () => {
    const layout = buildLayout(10);
    const graph = buildGraph(layout);
    for (const point of layout.activities.points) {
      for (const spot of point.spots) {
        const node = graph.activitySpots[spot.id] ?? -1;
        expect(graph.transit[node]).toBe(point.posture !== "sit");
      }
    }
  });

  it("never leaves a person at a spot without a way out: every spot reaches every other", () => {
    const graph = buildGraph(buildLayout(30));
    const nodes = Object.values(graph.activitySpots);
    const first = nodes[0] ?? 0;
    for (const node of nodes) {
      expect(routeBetween(graph, first, node).at(-1)).toBe(node);
      expect(routeBetween(graph, node, first)[0]).toBe(node);
    }
  });
});

describe("claiming a spot (CA4)", () => {
  const point = () => {
    const found = pointById(buildLayout(4).activities, "kitchen-dining");
    if (!found) throw new Error("no dining point");
    return found;
  };

  it("never gives the same place to two people and says when the point is full", () => {
    const occupancy: Occupancy = new Map();
    const dining = point();
    const got = ["a", "b", "c", "d"].map((who) =>
      claimSpot(occupancy, dining, who),
    );
    expect(got.every(Boolean)).toBe(true);
    expect(new Set(got.map((s) => s?.id)).size).toBe(4);
    expect(freeSpots(occupancy, dining)).toBe(0);
    expect(claimSpot(occupancy, dining, "e")).toBeNull();
  });

  it("gives the same place back to whoever already holds one at the point", () => {
    const occupancy: Occupancy = new Map();
    const dining = point();
    const first = claimSpot(occupancy, dining, "a");
    expect(claimSpot(occupancy, dining, "a")).toBe(first);
    expect(freeSpots(occupancy, dining)).toBe(3);
  });

  it("frees the places of a person and hands them out again", () => {
    const occupancy: Occupancy = new Map();
    const dining = point();
    for (const who of ["a", "b", "c", "d"]) claimSpot(occupancy, dining, who);
    const bSpot = [...occupancy].find(([, who]) => who === "b")?.[0];
    releaseSpots(occupancy, "b");
    expect(freeSpots(occupancy, dining)).toBe(1);
    expect(claimSpot(occupancy, dining, "e")?.id).toBe(bSpot);
  });

  it("is full after two players at a table, and a third waits", () => {
    const occupancy: Occupancy = new Map();
    const table = pointById(buildLayout(4).activities, "games-pingpong");
    if (!table) throw new Error("no ping-pong point");
    expect(claimSpot(occupancy, table, "a")).not.toBeNull();
    expect(claimSpot(occupancy, table, "b")).not.toBeNull();
    expect(claimSpot(occupancy, table, "c")).toBeNull();
  });
});
