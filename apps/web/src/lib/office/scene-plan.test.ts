import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildLayout } from "./layout";
import {
  advance,
  buildGraph,
  retarget,
  walkerAt,
  type Point,
  type RouteGraph,
} from "./routing";
import {
  buildScenePlan,
  footprintOf,
  GADGET_SIZE,
  gadgetFootprint,
  KIT_MODELS,
  MODEL_SIZE,
  officeObstacles,
  type Obstacle,
} from "./scene-plan";

const ROBOT_R = 0.4;
const hits = (p: Point, o: Obstacle) =>
  Math.abs(p.x - o.x) < o.width / 2 + ROBOT_R &&
  Math.abs(p.z - o.z) < o.depth / 2 + ROBOT_R;

/**
 * Points along every corridor of the graph, 0.25 apart. The last step into a
 * seat of a room (a sofa, a dining chair) is left out: that person sits at the
 * furniture by design (`activities.test.ts` walks every route up to it).
 */
function corridorPoints(graph: RouteGraph): Point[] {
  const out: Point[] = [];
  const sitting = new Set(
    Object.values(graph.activitySpots).filter((id) => !graph.transit[id]),
  );
  graph.adj.forEach((edges, a) => {
    const from = graph.points[a];
    if (!from) return;
    for (const { to } of edges) {
      if (to < a) continue;
      if (sitting.has(a) || sitting.has(to)) continue;
      const end = graph.points[to];
      if (!end) continue;
      const n = Math.max(
        1,
        Math.ceil(Math.hypot(end.x - from.x, end.z - from.z) / 0.25),
      );
      for (let k = 0; k <= n; k += 1) {
        out.push({
          x: from.x + ((end.x - from.x) * k) / n,
          z: from.z + ((end.z - from.z) * k) / n,
        });
      }
    }
  });
  return out;
}

describe("scene plan (spec 031)", () => {
  it.each([1, 4, 10, 17, 30])(
    "gives every desk a chair, a monitor and a keyboard, with %i agents (CA3)",
    (agents) => {
      const layout = buildLayout(agents);
      const plan = buildScenePlan(layout);
      for (const desk of layout.stations) {
        const near = (model: string, dz: number, tol = 0.2) =>
          plan.props.some(
            (p) =>
              p.model === model &&
              Math.abs(p.x - desk.x) < 0.3 &&
              Math.abs(p.z - (desk.z + dz)) < tol,
          );
        expect(near("desk", 0)).toBe(true);
        expect(near("chairDesk", -1.25, 0.05)).toBe(true);
        expect(near("computerScreen", 0.2)).toBe(true);
        expect(near("computerKeyboard", -0.18)).toBe(true);
      }
    },
  );

  it("has the zones of work, tools, manager, rest, game room and kitchen, and windows (CA1)", () => {
    for (const n of [1, 12, 30]) {
      const plan = buildScenePlan(buildLayout(n));
      expect(new Set(plan.zones.map((z) => z.id))).toEqual(
        new Set(["work", "tools", "manager", "rest", "games", "kitchen"]),
      );
      expect(plan.windows.length).toBeGreaterThanOrEqual(2);
      for (const tag of ["lounge", "pantry", "decor", "bench", "manager"]) {
        expect(plan.props.some((p) => p.tag === tag)).toBe(true);
      }
    }
  });

  it("keeps the whole furniture of the lowest level complete: every zone has pieces of level 1", () => {
    const plan = buildScenePlan(buildLayout(10));
    for (const tag of [
      "desk",
      "chair",
      "monitor",
      "lounge",
      "pantry",
      "decor",
    ]) {
      expect(plan.props.some((p) => p.level === 1 && p.tag === tag)).toBe(true);
    }
  });

  it("builds the tables of the game room in code, with a footprint and small things only at the higher levels (spec 036)", () => {
    const plan = buildScenePlan(buildLayout(10));
    const kinds = new Set(plan.gadgets.map((g) => g.kind));
    for (const kind of ["pingPong", "foosball", "pool", "tvScreen"] as const) {
      expect(kinds.has(kind)).toBe(true);
    }
    for (const g of plan.gadgets) {
      if (g.kind === "pingPong" || g.kind === "foosball" || g.kind === "pool") {
        expect(g.level).toBe(1);
        expect(g.solid).toBe(true);
        expect(gadgetFootprint(g).width).toBeCloseTo(GADGET_SIZE[g.kind][0]);
      }
      if (["ball", "paddle", "plate", "cup", "bowl"].includes(g.kind)) {
        expect(g.level).toBe(3);
      }
    }
    expect(plan.decals.map((d) => d.text)).toEqual(["GAME ROOM", "KITCHEN"]);
  });

  it("only uses models of the kit list, each with a known size", () => {
    const plan = buildScenePlan(buildLayout(30));
    for (const prop of plan.props) {
      expect(KIT_MODELS).toContain(prop.model);
      expect(MODEL_SIZE[prop.model]).toBeDefined();
    }
  });

  it("keeps desks and chairs inside the footprints the routing tests assume", () => {
    const layout = buildLayout(30);
    for (const o of officeObstacles(layout)) {
      if (o.tag === "desk") {
        expect(o.width).toBeLessThanOrEqual(2.5 + 1e-9);
        expect(o.depth).toBeLessThanOrEqual(1.2 + 1e-9);
      }
      if (o.tag === "chair") {
        expect(o.width).toBeLessThanOrEqual(0.74 + 1e-9);
        expect(o.depth).toBeLessThanOrEqual(0.78 + 1e-9);
      }
    }
  });

  it.each([1, 4, 9, 17, 30])(
    "puts no piece of furniture in a corridor, with %i agents (CA2)",
    (agents) => {
      const layout = buildLayout(agents);
      const graph = buildGraph(layout);
      const points = corridorPoints(graph);
      const seatNodes = new Set(graph.seats);
      const blocking: string[] = [];
      for (const o of officeObstacles(layout)) {
        // Desks, chairs and the seats of the rooms are covered by the routing tests (a seat is inside its own furniture).
        if (o.tag === "desk" || o.tag === "chair" || o.tag === "seat") continue;
        for (const [i, p] of points.entries()) {
          const nodeIsSeat = graph.points.some(
            (q, id) => seatNodes.has(id) && q.x === p.x && q.z === p.z,
          );
          if (nodeIsSeat) continue;
          if (hits(p, o)) {
            blocking.push(
              `${o.tag} at ${o.x.toFixed(2)},${o.z.toFixed(2)} blocks ${p.x.toFixed(2)},${p.z.toFixed(2)} (#${i})`,
            );
            break;
          }
        }
      }
      expect(blocking).toEqual([]);
    },
    60_000,
  );

  it("keeps every solid piece inside the office bounds", () => {
    for (const n of [4, 30]) {
      const layout = buildLayout(n);
      const { minX, maxX, minZ, maxZ } = layout.bounds;
      for (const o of officeObstacles(layout)) {
        expect(o.x - o.width / 2).toBeGreaterThanOrEqual(minX - 1e-6);
        expect(o.x + o.width / 2).toBeLessThanOrEqual(maxX + 1e-6);
        expect(o.z - o.depth / 2).toBeGreaterThanOrEqual(minZ - 1e-6);
        expect(o.z + o.depth / 2).toBeLessThanOrEqual(maxZ + 1e-6);
      }
    }
  });

  it("keeps every rest spot clear of the furniture, and reachable from every seat", () => {
    const layout = buildLayout(30);
    const graph = buildGraph(layout);
    expect(graph.restSpots).toHaveLength(layout.service.rest.slots.length);
    const solid = officeObstacles(layout).filter(
      (o) => o.tag !== "chair" && o.tag !== "desk" && o.tag !== "seat",
    );
    for (const slot of layout.service.rest.slots) {
      expect(solid.some((o) => hits(slot, o))).toBe(false);
    }
    for (const seat of graph.seats.filter((_, i) => i % 7 === 0)) {
      for (const spot of graph.restSpots.filter((_, i) => i % 9 === 0)) {
        const w = walkerAt(graph, seat);
        retarget(graph, w, spot);
        expect(w.route.at(-1)).toBe(spot);
        for (let i = 0; i < 20_000 && w.route.length > 0; i += 1) {
          advance(graph, w, 0.25);
          const bad = solid.find((o) => hits(w, o));
          expect(bad).toBeUndefined();
        }
        expect(w.at).toBe(spot);
      }
    }
  });

  it("has a footprint that follows the turn of the piece", () => {
    const a = footprintOf({
      model: "desk",
      x: 0,
      z: 0,
      ry: Math.PI / 2,
      level: 1,
      tag: "desk",
    });
    expect(a.width).toBeCloseTo(MODEL_SIZE.desk[2], 5);
    expect(a.depth).toBeCloseTo(MODEL_SIZE.desk[0], 5);
  });
});

describe("kit files (CA7)", () => {
  const dir = path.resolve(
    import.meta.dirname,
    "../../../public/office/furniture",
  );

  it("has every model the plan uses, and stays far below the weight budget", () => {
    let total = 0;
    for (const name of KIT_MODELS) {
      const file = path.join(dir, `${name}.glb`);
      expect(existsSync(file), `${name}.glb`).toBe(true);
      total += statSync(file).size;
    }
    // The budget of 25 MB is shared with spec 030; the office loads well under 1 MB.
    expect(total).toBeLessThan(1_000_000);
  });

  it("lists the license next to the files", () => {
    expect(existsSync(path.join(dir, "LICENSE-kenney-furniture-kit.txt"))).toBe(
      true,
    );
  });
});
