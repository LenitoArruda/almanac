/**
 * Office floor plan (spec 027), pure: no Three.js. The desks sit on a grid whose
 * capacity grows in steps, so an agent keeps its desk while others come and go
 * and the whole office only reflows when it crosses a step.
 */

import { buildActivities, type Activities } from "./activities";
import { buildRest, buildService, type ServiceStations } from "./stations";

export type StationKind = "desk" | "tools" | "manager";

/**
 * A place a robot can be at. `OfficeLayout.stations` holds only the desks (the
 * engine indexes it by desk slot); the tools station and the manager desk
 * (spec 028) live in `OfficeLayout.service`, see `stations.ts`.
 */
export type Station = {
  id: string;
  kind: StationKind;
  /** Desk number; also the slot an agent is assigned to. */
  index: number;
  x: number;
  z: number;
};

/** Where a robot sits relative to its desk centre (the chair is behind the desk). */
export const SEAT_OFFSET = -1.25;

/** Centre-to-centre distance between desks, in scene units (about metres). */
export const DESK_PITCH_X = 4.6;
export const DESK_PITCH_Z = 5.4;

/** Capacity steps: [desks, columns]. Beyond the last one the grid is computed. */
const STEPS: readonly (readonly [number, number])[] = [
  [4, 2],
  [6, 3],
  [9, 3],
  [12, 4],
  [16, 4],
  [20, 5],
  [25, 5],
  [30, 6],
];

export type OfficeLayout = {
  capacity: number;
  cols: number;
  rows: number;
  /** Only the desks: the engine indexes this list by desk slot. */
  stations: Station[];
  /** The tools station and the manager desk (strip behind the first row, spec 028) and the rest area (in front of the last row, spec 031). */
  service: ServiceStations;
  /** The game room and the kitchen, with their activity points (spec 036); the stations above are untouched. */
  activities: Activities;
  /** Floor area the desks and the service strip occupy, plus a margin all around. */
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
};

export function gridFor(agentCount: number): {
  capacity: number;
  cols: number;
} {
  const step = STEPS.find(([capacity]) => capacity >= agentCount);
  if (step) return { capacity: step[0], cols: step[1] };
  const cols = Math.ceil(Math.sqrt(agentCount * 1.5));
  return { capacity: cols * Math.ceil(agentCount / cols), cols };
}

export function buildLayout(agentCount: number): OfficeLayout {
  const { capacity, cols } = gridFor(agentCount);
  const rows = Math.ceil(capacity / cols);
  const stations: Station[] = [];
  for (let index = 0; index < capacity; index += 1) {
    const col = index % cols;
    const row = Math.floor(index / cols);
    stations.push({
      id: `desk-${index}`,
      kind: "desk",
      index,
      x: (col - (cols - 1) / 2) * DESK_PITCH_X,
      z: (row - (rows - 1) / 2) * DESK_PITCH_Z,
    });
  }
  const halfX = ((cols - 1) / 2) * DESK_PITCH_X + DESK_PITCH_X * 0.9;
  const halfZ = ((rows - 1) / 2) * DESK_PITCH_Z + DESK_PITCH_Z * 0.9;
  const { service, minZ } = buildService(stations[0]?.z ?? 0, halfX, capacity);
  // The rest area (spec 031) sits in front of the last row; nothing above it moves.
  const { rest, maxZ } = buildRest(
    stations[stations.length - 1]?.z ?? 0,
    halfX,
    capacity,
  );
  return {
    capacity,
    cols,
    rows,
    stations,
    service: { ...service, rest },
    activities: buildActivities(rest, halfX),
    bounds: {
      minX: -halfX,
      maxX: halfX,
      minZ: Math.min(-halfZ, minZ),
      maxZ: Math.max(halfZ, maxZ),
    },
  };
}

/**
 * Keeps every agent that is still present on its desk; a new agent takes the
 * lowest free desk and a removed agent frees its own. Order of `ids` only breaks
 * ties between agents that arrive together.
 */
export function assignDesks(
  previous: ReadonlyMap<string, number>,
  ids: readonly string[],
): Map<string, number> {
  const next = new Map<string, number>();
  const used = new Set<number>();
  for (const id of ids) {
    const slot = previous.get(id);
    if (slot !== undefined && !used.has(slot)) {
      next.set(id, slot);
      used.add(slot);
    }
  }
  let free = 0;
  for (const id of ids) {
    if (next.has(id)) continue;
    while (used.has(free)) free += 1;
    next.set(id, free);
    used.add(free);
  }
  return next;
}

/** Desks needed to seat everyone: the highest desk number in use, plus one. */
export function desksNeeded(slots: ReadonlyMap<string, number>): number {
  let highest = -1;
  for (const slot of slots.values()) highest = Math.max(highest, slot);
  return highest + 1;
}
