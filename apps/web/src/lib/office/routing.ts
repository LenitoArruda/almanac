import { DESK_PITCH_X, SEAT_OFFSET, type OfficeLayout } from "./layout";
import { LANE_BELOW_ROW, type StationWish } from "./stations";

/**
 * How robots walk (spec 028), pure: no Three.js. The office has a network of
 * corridors (the aisles between desk columns, the lanes between desk rows and
 * the lane in front of the service strip). A robot only ever walks along that
 * network, from its seat to the aisle, along the lanes, then to a spot at a
 * station, so it never crosses a desk, a chair or a piece of furniture. A new
 * destination replans from where the robot is, never from where it was told to
 * start, so it neither teleports nor queues old trips (CA4).
 */

export type Point = { x: number; z: number };
type Edge = { to: number; cost: number };

export type RouteGraph = {
  points: Point[];
  adj: Edge[][];
  /** Seat node of each desk, by desk number. */
  seats: number[];
  /** Seats are destinations only: a route never passes through someone's chair. */
  transit: boolean[];
  /** Standing-spot node of each shared station, by spot number. */
  spots: Record<Exclude<StationWish, "desk">, number[]>;
  /** Standing-spot node of the rest area (spec 031), by spot number; its station is not a wish yet. */
  restSpots: number[];
  /** Node of every activity spot (spec 036) by the spot's id; seated ones are destinations only. */
  activitySpots: Record<string, number>;
};

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const keyOf = (p: Point) => `${p.x.toFixed(3)}|${p.z.toFixed(3)}`;

export function buildGraph(layout: OfficeLayout): RouteGraph {
  const points: Point[] = [];
  const adj: Edge[][] = [];
  const index = new Map<string, number>();
  const node = (x: number, z: number): number => {
    const p = { x, z };
    const key = keyOf(p);
    const known = index.get(key);
    if (known !== undefined) return known;
    points.push(p);
    adj.push([]);
    index.set(key, points.length - 1);
    return points.length - 1;
  };
  const link = (a: number, b: number) => {
    if (a === b) return;
    const pa = points[a];
    const pb = points[b];
    if (!pa || !pb) return;
    const cost = dist(pa, pb);
    adj[a]?.push({ to: b, cost });
    adj[b]?.push({ to: a, cost });
  };
  const chain = (ids: number[]) => {
    for (let i = 1; i < ids.length; i += 1) {
      const a = ids[i - 1];
      const b = ids[i];
      if (a !== undefined && b !== undefined) link(a, b);
    }
  };

  const { cols, rows, stations: desks, service } = layout;
  const aisleX = (k: number) => (k - cols / 2) * DESK_PITCH_X;
  const rowZ = (r: number) => desks[r * cols]?.z ?? 0;
  const laneZ = (j: number) =>
    j === 0 ? service.laneZ : rowZ(j - 1) + LANE_BELOW_ROW;

  // Columns of standing spots reach the lane in front of the strip.
  const spotColumns = new Set<number>();
  for (const station of [service.tools, service.manager]) {
    for (const s of station.slots) spotColumns.add(Number(s.x.toFixed(3)));
  }

  const restColumns = new Set<number>();
  for (const s of service.rest.slots) restColumns.add(Number(s.x.toFixed(3)));

  // Vertical aisles, with a junction at the height of every seat row.
  for (let k = 0; k <= cols; k += 1) {
    const ids: number[] = [];
    for (let j = 0; j <= rows; j += 1) {
      ids.push(node(aisleX(k), laneZ(j)));
      if (j < rows) ids.push(node(aisleX(k), rowZ(j) + SEAT_OFFSET));
    }
    chain(ids);
  }
  // Horizontal lanes.
  for (let j = 0; j <= rows; j += 1) {
    const xs = Array.from({ length: cols + 1 }, (_, k) => aisleX(k));
    if (j === 0) xs.push(...spotColumns);
    if (j === rows) xs.push(...restColumns);
    xs.sort((a, b) => a - b);
    chain(xs.map((x) => node(x, laneZ(j))));
  }
  // Seats: sideways out of the chair to the aisle on either side of the desk.
  const seats = desks.map((desk) => {
    const col = desk.index % cols;
    const seatZ = desk.z + SEAT_OFFSET;
    const seat = node(desk.x, seatZ);
    link(seat, node(aisleX(col), seatZ));
    link(seat, node(aisleX(col + 1), seatZ));
    return seat;
  });
  // Spots: one column per x, nearest to the lane first.
  const spots: RouteGraph["spots"] = { tools: [], manager: [] };
  for (const kind of ["tools", "manager"] as const) {
    const station = service[kind];
    const byColumn = new Map<number, number[]>();
    station.slots.forEach((slot, i) => {
      const id = node(slot.x, slot.z);
      spots[kind][i] = id;
      const column = byColumn.get(Number(slot.x.toFixed(3))) ?? [];
      column.push(id);
      byColumn.set(Number(slot.x.toFixed(3)), column);
    });
    for (const [x, ids] of byColumn) {
      ids.sort((a, b) => (points[b]?.z ?? 0) - (points[a]?.z ?? 0));
      chain([node(x, service.laneZ), ...ids]);
    }
  }
  // Rest spots (spec 031): columns hang from the lane below the last desk row.
  const restSpots: number[] = [];
  const restByColumn = new Map<number, number[]>();
  service.rest.slots.forEach((slot, i) => {
    const id = node(slot.x, slot.z);
    restSpots[i] = id;
    const key = Number(slot.x.toFixed(3));
    restByColumn.set(key, [...(restByColumn.get(key) ?? []), id]);
  });
  for (const [x, ids] of restByColumn) {
    ids.sort((a, b) => (points[a]?.z ?? 0) - (points[b]?.z ?? 0));
    chain([node(x, laneZ(rows)), ...ids]);
  }
  // The corridors of the game room and the kitchen (spec 036), hung from the rest spots.
  const { network, points: activityPoints } = layout.activities;
  for (const line of network.chains) chain(line.map((p) => node(p.x, p.z)));
  for (const [a, b] of network.joins) link(node(a.x, a.z), node(b.x, b.z));
  const activitySpots: Record<string, number> = {};
  const seatSet = new Set(seats);
  for (const point of activityPoints) {
    for (const spot of point.spots) {
      const id = node(spot.x, spot.z);
      activitySpots[spot.id] = id;
      // Like a desk chair, a sofa or a dining chair is a destination, never a way through.
      if (point.posture === "sit") seatSet.add(id);
    }
  }
  const transit = points.map((_, i) => !seatSet.has(i));
  return { points, adj, seats, transit, spots, restSpots, activitySpots };
}

/** Shortest distances to `goal` and, for each node, the neighbour to step to on the way. */
function distancesTo(graph: RouteGraph, goal: number) {
  const n = graph.points.length;
  const best = new Array<number>(n).fill(Infinity);
  const next = new Array<number>(n).fill(-1);
  const done = new Array<boolean>(n).fill(false);
  best[goal] = 0;
  for (let step = 0; step < n; step += 1) {
    let u = -1;
    for (let i = 0; i < n; i += 1) {
      if (!done[i] && (u < 0 || (best[i] ?? Infinity) < (best[u] ?? Infinity)))
        u = i;
    }
    if (u < 0 || best[u] === Infinity) break;
    done[u] = true;
    // A seat can start or end a route, never be crossed on the way (it is inside a chair).
    if (u !== goal && graph.transit[u] === false) continue;
    for (const edge of graph.adj[u] ?? []) {
      const candidate = (best[u] ?? 0) + edge.cost;
      if (candidate < (best[edge.to] ?? Infinity)) {
        best[edge.to] = candidate;
        next[edge.to] = u;
      }
    }
  }
  return { best, next };
}

/** The nodes to walk through from `from` to `to`, `from` first (empty when unreachable). */
export function routeBetween(
  graph: RouteGraph,
  from: number,
  to: number,
): number[] {
  const { next } = distancesTo(graph, to);
  const route = [from];
  let current = from;
  while (current !== to) {
    current = next[current] ?? -1;
    if (current < 0) return [];
    route.push(current);
  }
  return route;
}

/** A robot on the network: standing at a node, walking between two, or off the network. */
export type Walker = {
  x: number;
  z: number;
  /** Direction it faces (radians, `atan2(dx, dz)`). */
  heading: number;
  /** The node it stands at; `null` while walking or off the network. */
  at: number | null;
  /** The node it last passed. */
  last: number | null;
  /** Nodes still to walk through, in order; the first is the one it is heading to. */
  route: number[];
};

export function walkerAt(graph: RouteGraph, node: number, heading = 0): Walker {
  const p = graph.points[node] ?? { x: 0, z: 0 };
  return { x: p.x, z: p.z, heading, at: node, last: node, route: [] };
}

/** A walker that is not on the network (after the office was rebuilt): it will rejoin it. */
export function walkerFree(x: number, z: number, heading = 0): Walker {
  return { x, z, heading, at: null, last: null, route: [] };
}

/**
 * Points the walker at `goal`. From a standing spot the route is the shortest
 * path; while walking it continues to the next node or turns back to the last
 * one, whichever is shorter overall; off the network it first rejoins at the best
 * node. Whatever route it had is dropped, so quick changes never pile up trips.
 */
export function retarget(graph: RouteGraph, w: Walker, goal: number): void {
  if (w.at === goal) {
    w.route = [];
    return;
  }
  const { best, next } = distancesTo(graph, goal);
  const here: Point = { x: w.x, z: w.z };
  const candidates: number[] = [];
  if (w.at !== null) candidates.push(w.at);
  else if (w.route.length > 0) {
    const ahead = w.route[0];
    if (ahead !== undefined) candidates.push(ahead);
    if (w.last !== null) candidates.push(w.last);
  } else {
    for (let i = 0; i < graph.points.length; i += 1) candidates.push(i);
  }
  let start = -1;
  let cheapest = Infinity;
  for (const id of candidates) {
    const p = graph.points[id];
    if (!p) continue;
    const cost = (w.at === id ? 0 : dist(here, p)) + (best[id] ?? Infinity);
    if (cost < cheapest) {
      cheapest = cost;
      start = id;
    }
  }
  if (start < 0 || cheapest === Infinity) return;
  const route: number[] = w.at === start ? [] : [start];
  let current = start;
  while (current !== goal) {
    current = next[current] ?? -1;
    if (current < 0) return;
    route.push(current);
  }
  w.route = route;
  w.at = null;
}

/** Moves the walker `distance` along its route; returns whether it moved. */
export function advance(
  graph: RouteGraph,
  w: Walker,
  distance: number,
): boolean {
  let left = distance;
  let moved = false;
  while (left > 1e-9 && w.route.length > 0) {
    const id = w.route[0];
    const target = id === undefined ? undefined : graph.points[id];
    if (id === undefined || !target) {
      w.route.shift();
      continue;
    }
    const dx = target.x - w.x;
    const dz = target.z - w.z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-6) w.heading = Math.atan2(dx, dz);
    if (d <= left) {
      w.x = target.x;
      w.z = target.z;
      left -= d;
      w.last = id;
      w.route.shift();
      moved = moved || d > 1e-6;
    } else {
      w.x += (dx / d) * left;
      w.z += (dz / d) * left;
      left = 0;
      moved = true;
    }
  }
  if (w.route.length === 0 && w.last !== null) w.at = w.last;
  else if (w.route.length > 0) w.at = null;
  return moved;
}

/**
 * Walking speed in scene units per second. A person is about 1.9 units tall, so
 * 2.2 is a natural, slightly brisk walk (the first version used 5, which looked
 * like running once the robots became people). The longest trip of a full 30 desk
 * office (about 52 units) takes about 24 seconds, most trips far less.
 */
export const WALK_SPEED = 2.2;

/** Length of a route from the node the walker is at (for the tests and the speed choice). */
export function routeLength(graph: RouteGraph, from: number, to: number) {
  return distancesTo(graph, to).best[from] ?? Infinity;
}
