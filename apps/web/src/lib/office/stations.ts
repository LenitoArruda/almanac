import type { AppearanceKey } from "./appearance";
import type { Station, StationKind } from "./layout";

/**
 * The stations of the office beyond the desks (spec 028), pure: no Three.js.
 * Where a robot goes for each state, how the shared stations hand out standing
 * spots, and where the tools station and the manager desk stand (a service
 * strip behind the first row of desks).
 */

/** Where a robot can be: its own desk, the tools station or the manager desk. */
export type StationWish = StationKind;

export type Spot = { x: number; z: number };

/** A shared station: a piece of furniture plus the spots robots stand at in front of it. */
export type ServiceStation = Station & {
  /** Furniture footprint, centred on `x`/`z`. */
  width: number;
  depth: number;
  /** Standing spots, in the order they are handed out (nearest the furniture first). */
  slots: Spot[];
  /** Heading (radians, `atan2(dx, dz)`) a robot takes when it stands at a spot. */
  facing: number;
};

/**
 * The rest area (spec 031, used by 035): a band in front of the last desk row
 * with standing or lying spots right below the lane, and the band of the game
 * room and the kitchen (spec 036) beyond them. It is not a `StationKind`: no state is sent
 * there yet (`stationFor` is unchanged), so the contract of 028 stays as it was.
 */
export type RestStation = Omit<ServiceStation, "kind"> & {
  kind: "rest";
  /** Z where the furniture band starts (its edge nearest the desks). */
  furnitureZ: number;
  /** Depth of the furniture band. */
  furnitureDepth: number;
};

export type ServiceStations = {
  tools: ServiceStation;
  manager: ServiceStation;
  /** Z of the corridor between the first desk row and the service strip. */
  laneZ: number;
  /** The rest area in front of the last row (spec 031). */
  rest: RestStation;
};

export const SLOT_PITCH_X = 1.35;
export const SLOT_PITCH_Z = 1.25;
/** Distance from the first row's desk centre to the corridor in front of the strip. */
export const LANE_GAP = 2.4;
const MAX_SLOT_ROWS = 4;
const MIN_SLOT_ROWS = 2;
const LANE_TO_FIRST_ROW = 1.1;
const BENCH_DEPTH = 1.1;
const FRONT_TO_ROW = 1.0;
/** Where the water cooler stands against the back wall (see `buildFurniture`). */
const COOLER_CLEARANCE = 4.1;
/** Centre of the free band between two desk rows: desks end at +0.6, the next chair back is at +3.7. */
export const LANE_BELOW_ROW = 2.15;
const REST_EDGE = 1.6;
const REST_FIRST_ROW = 1.1;
const REST_MAX_ROWS = 3;
const REST_FURNITURE_GAP = 0.85;
/**
 * Depth of the band in front of the rest spots. Since spec 036 it holds the game
 * room and the kitchen (see `activities.ts`); before it held a row of sofas and
 * the pantry, 2.6 deep, which is still the depth of the lounge in a wide office.
 */
export const REST_FURNITURE_DEPTH = 7.8;
/** Depth of the lounge that keeps the gap between the two rooms (spec 031's band). */
export const LOUNGE_DEPTH = 2.6;
const REST_BACK_MARGIN = 0.6;

/**
 * Where each state is handled (decision of spec 028, recorded in its plan):
 * acting and observing at the tools station, waiting for approval at the
 * manager desk, everything else (including idle, asleep and the final states)
 * at the robot's own desk.
 */
export function stationFor(key: AppearanceKey): StationWish {
  switch (key) {
    case "acting":
    case "observing":
      return "tools";
    case "awaiting_approval":
      return "manager";
    default:
      return "desk";
  }
}

/** States in the middle of a run that stay at the desk: the robot may linger elsewhere between steps. */
const MID_RUN: readonly AppearanceKey[] = [
  "starting",
  "planning",
  "perceiving",
  "reasoning",
  "iterating",
];

/** A robot that is not away from the desk because of a run step: it goes home at once. */
export const isMidRun = (key: AppearanceKey) => MID_RUN.includes(key);

/** How long a robot waits at a station for the next step before walking home (seconds). */
export const RETURN_DELAY_S = 2.5;

/**
 * Where a robot should be given where it is and what its state wants. Leaving
 * for a station is immediate; going back to the desk waits `RETURN_DELAY_S`
 * while the run is only between two steps (reasoning, iterating...), so a loop
 * that alternates "acting" and "reasoning" does not make the robot commute on
 * every iteration. Finished, idle and deactivated agents go home at once.
 */
export function settleStation(input: {
  current: StationWish;
  wish: StationWish;
  /** Since when (scene seconds) the robot has wanted `wish`. */
  wishSince: number;
  now: number;
  midRun: boolean;
}): StationWish {
  const { current, wish, wishSince, now, midRun } = input;
  if (wish === current) return current;
  if (wish !== "desk") return wish;
  if (!midRun) return "desk";
  return now - wishSince >= RETURN_DELAY_S ? "desk" : current;
}

/**
 * Hands out the spots of one station. An agent that already has a spot and still
 * wants the station keeps it; the others take the lowest free spot in order.
 * Agents beyond `capacity` get none: they wait at their desk (CA3) and take a
 * spot as soon as one frees up. Order of `wanting` only breaks ties.
 */
export function assignSpots(
  previous: ReadonlyMap<string, number>,
  wanting: readonly string[],
  capacity: number,
): Map<string, number> {
  const next = new Map<string, number>();
  const used = new Set<number>();
  for (const id of wanting) {
    const spot = previous.get(id);
    if (spot !== undefined && spot < capacity && !used.has(spot)) {
      next.set(id, spot);
      used.add(spot);
    }
  }
  let free = 0;
  for (const id of wanting) {
    if (next.has(id)) continue;
    while (used.has(free) && free < capacity) free += 1;
    if (free >= capacity) break;
    next.set(id, free);
    used.add(free);
  }
  return next;
}

/** Columns centre-out, so the first spots are in front of the furniture. */
function columnOrder(count: number): number[] {
  const mid = (count - 1) / 2;
  return Array.from({ length: count }, (_, c) => c).sort(
    (a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b,
  );
}

function makeSlots(
  centerX: number,
  laneZ: number,
  perRow: number,
  rows: number,
): { slots: Spot[]; benchZ: number } {
  // Row 0 is the nearest to the furniture; the last row is `LANE_TO_FIRST_ROW` from the corridor.
  const rowZ = (k: number) =>
    laneZ - LANE_TO_FIRST_ROW - SLOT_PITCH_Z * (rows - 1 - k);
  const order = columnOrder(perRow);
  const slots: Spot[] = [];
  for (let k = 0; k < rows; k += 1) {
    for (const c of order) {
      slots.push({
        x: centerX + (c - (perRow - 1) / 2) * SLOT_PITCH_X,
        z: rowZ(k),
      });
    }
  }
  return { slots, benchZ: rowZ(0) - FRONT_TO_ROW - BENCH_DEPTH / 2 };
}

/**
 * The service strip: the tools station on the left and the manager desk on the
 * right, both against the back wall and behind the first desk row, each with
 * enough spots in front of it for every agent in the office. `minZ` is where the
 * back wall must stand so the strip fits.
 */
export function buildService(
  firstRowZ: number,
  halfX: number,
  capacity: number,
): { service: Omit<ServiceStations, "rest">; minZ: number } {
  const laneZ = firstRowZ - LANE_GAP;
  const zoneWidth = halfX - 1.6 - 0.7;
  const perRow = Math.max(1, Math.floor(zoneWidth / SLOT_PITCH_X));
  const rows = Math.min(
    MAX_SLOT_ROWS,
    Math.max(MIN_SLOT_ROWS, Math.ceil(capacity / perRow)),
  );
  const toolsX = -(0.7 + zoneWidth / 2);
  const managerX = Math.min(0.7 + zoneWidth / 2, halfX - COOLER_CLEARANCE);
  const tools = makeSlots(toolsX, laneZ, perRow, rows);
  const manager = makeSlots(managerX, laneZ, perRow, rows);
  const make = (
    id: string,
    kind: "tools" | "manager",
    x: number,
    made: { slots: Spot[]; benchZ: number },
    width: number,
  ): ServiceStation => ({
    id,
    kind,
    index: 0,
    x,
    z: made.benchZ,
    width,
    depth: BENCH_DEPTH,
    slots: made.slots,
    facing: Math.PI,
  });
  return {
    service: {
      tools: make("tools", "tools", toolsX, tools, 3.2),
      manager: make("manager", "manager", managerX, manager, 2.4),
      laneZ,
    },
    minZ: tools.benchZ - 1.55,
  };
}

/**
 * The rest area: spots in rows below the lane in front of the last desk row
 * (nearest the lane first, centre-out), enough for every agent, and the
 * furniture band beyond them. `maxZ` is where the front edge of the office
 * stands so the whole band fits. Nothing above the lane moves.
 */
export function buildRest(
  lastRowZ: number,
  halfX: number,
  capacity: number,
): { rest: RestStation; maxZ: number } {
  const laneZ = lastRowZ + LANE_BELOW_ROW;
  const perRow = Math.max(
    1,
    Math.floor((2 * halfX - 2 * REST_EDGE) / SLOT_PITCH_X),
  );
  const rows = Math.min(
    REST_MAX_ROWS,
    Math.max(MIN_SLOT_ROWS, Math.ceil(capacity / perRow)),
  );
  const order = columnOrder(perRow);
  const slots: Spot[] = [];
  for (let k = 0; k < rows; k += 1) {
    for (const c of order) {
      slots.push({
        x: (c - (perRow - 1) / 2) * SLOT_PITCH_X,
        z: laneZ + REST_FIRST_ROW + k * SLOT_PITCH_Z,
      });
    }
  }
  const lastSlotZ = laneZ + REST_FIRST_ROW + (rows - 1) * SLOT_PITCH_Z;
  const furnitureZ = lastSlotZ + REST_FURNITURE_GAP;
  const maxZ = furnitureZ + REST_FURNITURE_DEPTH + REST_BACK_MARGIN;
  const top = laneZ + 0.5;
  return {
    rest: {
      id: "rest",
      kind: "rest",
      index: 0,
      x: 0,
      z: (top + maxZ) / 2,
      width: 2 * halfX,
      depth: maxZ - top,
      slots,
      // A person resting looks towards the camera: away from the desks.
      facing: 0,
      furnitureZ,
      furnitureDepth: REST_FURNITURE_DEPTH,
    },
    maxZ,
  };
}

export type Footprint = { x: number; z: number; width: number; depth: number };

/**
 * Footprints of the furniture of the service strip (the workbench and its racks,
 * the manager desk and its chair), matching `station-furniture.ts`. The tests
 * walk every route against them.
 */
export function serviceObstacles(
  service: Pick<ServiceStations, "tools" | "manager">,
): Footprint[] {
  const { tools, manager } = service;
  const out: Footprint[] = [
    { x: tools.x, z: tools.z, width: tools.width, depth: tools.depth },
    { x: manager.x, z: manager.z, width: manager.width, depth: manager.depth },
    {
      x: manager.x,
      z: manager.z - manager.depth / 2 - 0.55,
      width: 0.8,
      depth: 0.8,
    },
  ];
  for (const side of [-1, 1]) {
    out.push({
      x: tools.x + side * (tools.width / 2 + 0.5),
      z: tools.z,
      width: 0.8,
      depth: 0.7,
    });
  }
  return out;
}
