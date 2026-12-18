import type { FloorPatch, Gadget, Prop } from "./scene-plan";
import type { RestStation, Spot } from "./stations";

/**
 * The game room and the kitchen of the office (spec 036), pure: no Three.js.
 * They fill the band in front of the rest area (the sofas and the pantry of spec
 * 031 grew into them): the game room on the left, the kitchen on the right and,
 * in a wide office, the old lounge in the gap between them.
 *
 * Each room is drawn in its own coordinates (`u` across from its left edge, `v`
 * down from the line where the rest area ends) and carries three things: the
 * pieces of furniture, the activity points (places a person can stand or sit at,
 * with a capacity and a facing) and a small network of corridors. Every corridor
 * and every spot keeps at least a person's radius (0.4) from the solid pieces,
 * which the tests walk for every desk and every spot. A spot is not a station of
 * spec 028: the states still go where `stationFor` sends them, and specs 037 to
 * 039 decide who uses which point.
 */

export type ActivityKind =
  | "pingpong"
  | "foosball"
  | "pool"
  | "console"
  | "dining"
  | "counter"
  | "fridge";

export type ActivityRoomId = "games" | "kitchen";

/** Standing at the furniture or sitting on it (a sofa, a chair). */
export type Posture = "stand" | "sit";

export type ActivitySpot = {
  /** `<point id>:<index>`, unique in the office. */
  id: string;
  x: number;
  z: number;
  /** Heading (radians, `atan2(dx, dz)`) a person takes at the spot. */
  facing: number;
  posture: Posture;
};

export type ActivityPoint = {
  id: string;
  kind: ActivityKind;
  room: ActivityRoomId;
  posture: Posture;
  /** How many people the point takes: always `spots.length`. */
  capacity: number;
  spots: ActivitySpot[];
  /** The people at the point play or watch together (a pair at a table, two on the sofa). */
  together: boolean;
};

export type ActivityRoom = {
  id: ActivityRoomId;
  /** Centre of the floor area. */
  x: number;
  z: number;
  width: number;
  depth: number;
};

/** The corridors of the rooms, for the routing: lines of nodes, and where they join the rest area. */
export type ActivityNetwork = {
  /** Consecutive points of a chain are linked. */
  chains: Spot[][];
  /** Pairs of points that are linked too: the entrance line of a room and the rest spots above it. */
  joins: [Spot, Spot][];
};

/** A sign painted on the floor at the entrance of a room (readable from the front of the office). */
export type FloorDecal = {
  text: string;
  color: number;
  x: number;
  z: number;
  width: number;
  depth: number;
};

export type Activities = {
  rooms: ActivityRoom[];
  points: ActivityPoint[];
  props: Prop[];
  gadgets: Gadget[];
  floors: FloorPatch[];
  decals: FloorDecal[];
  network: ActivityNetwork;
  /** Where the old lounge goes: the free span between the two rooms (null when there is none). */
  gap: { from: number; to: number } | null;
};

export const GAME_ROOM_WIDTH = 6.6;
export const KITCHEN_WIDTH = 5.5;
/** Margin between a room and the side of the office. */
export const ROOM_EDGE = 0.3;
/** Margin between the rooms and the lounge in the gap. */
const GAP_MARGIN = 0.3;
/** Smallest gap that still gets a lounge: one sofa, one chair, and room to move. */
const MIN_GAP = 3.4;
/** Distance of the entrance line (the "spine" of a room) below the rest area. */
const SPINE_V = 0.55;

const PI = Math.PI;
const round3 = (n: number) => Number(n.toFixed(3));
const face = (dx: number, dz: number) => Math.atan2(dx, dz);

type RoomFrame = {
  /** x of the room's left edge and z of the line where the rest area ends. */
  left: number;
  top: number;
  width: number;
  depth: number;
};

/** The frame of a room at `left`; `u` and `v` are its own coordinates. */
function frame(left: number, top: number, width: number, depth: number) {
  const f: RoomFrame = { left, top, width, depth };
  return {
    f,
    x: (u: number) => round3(left + u),
    z: (v: number) => round3(top + v),
    pt: (u: number, v: number): Spot => ({
      x: round3(left + u),
      z: round3(top + v),
    }),
  };
}

type Builder = ReturnType<typeof frame>;

function makePoint(
  room: ActivityRoomId,
  kind: ActivityKind,
  posture: Posture,
  together: boolean,
  spots: { at: Spot; facing: number }[],
): ActivityPoint {
  const id = `${room}-${kind}`;
  return {
    id,
    kind,
    room,
    posture,
    capacity: spots.length,
    together,
    spots: spots.map(({ at, facing }, i) => ({
      id: `${id}:${i}`,
      x: at.x,
      z: at.z,
      facing,
      posture,
    })),
  };
}

/**
 * The entrance line of a room, level with a row of nodes a little below the rest
 * area, and the joins that hang it from the columns of rest spots above.
 */
function entrance(
  b: Builder,
  rest: RestStation,
  uMin: number,
  uMax: number,
  extra: number[],
): { chain: Spot[]; joins: [Spot, Spot][] } {
  const lastRestZ = rest.slots.reduce((z, s) => Math.max(z, s.z), -Infinity);
  const columns = new Set(rest.slots.map((s) => round3(s.x)));
  const xs = new Set(extra.map((u) => b.x(u)));
  const joins: [Spot, Spot][] = [];
  const spineZ = b.z(SPINE_V);
  for (const x of columns) {
    if (x < b.x(uMin) - 1e-6 || x > b.x(uMax) + 1e-6) continue;
    xs.add(x);
    joins.push([
      { x, z: spineZ },
      { x, z: round3(lastRestZ) },
    ]);
  }
  const chain = [...xs]
    .sort((a, c) => a - c)
    .map((x): Spot => ({ x, z: spineZ }));
  return { chain, joins };
}

function gameRoom(
  b: Builder,
  rest: RestStation,
): {
  points: ActivityPoint[];
  props: Prop[];
  gadgets: Gadget[];
  chains: Spot[][];
  joins: [Spot, Spot][];
} {
  const { pt, x, z } = b;
  const props: Prop[] = [];
  const gadgets: Gadget[] = [];
  const prop = (p: Omit<Prop, "level"> & { level?: Prop["level"] }) =>
    props.push({ level: 1, ...p });
  const gadget = (g: Omit<Gadget, "level"> & { level?: Gadget["level"] }) =>
    gadgets.push({ level: 1, ...g });

  // Tables: ping-pong (long axis along z), foosball and pool (long axis along x).
  gadget({
    kind: "pingPong",
    x: x(1.6),
    z: z(2.95),
    tag: "game",
    solid: true,
  });
  gadget({
    kind: "foosball",
    x: x(4.6),
    z: z(2.0),
    tag: "game",
    solid: true,
  });
  gadget({ kind: "pool", x: x(4.6), z: z(4.55), tag: "game", solid: true });
  // Small things on the tables (high quality): a ball and two paddles, the pool balls.
  gadget({
    kind: "ball",
    x: x(1.45),
    y: 0.76,
    z: z(2.45),
    level: 3,
    tag: "small",
  });
  for (const side of [-1, 1]) {
    gadget({
      kind: "paddle",
      x: x(1.6 + side * 0.45),
      y: 0.76,
      z: z(side < 0 ? 1.7 : 4.2),
      ry: side * 0.5,
      level: 3,
      tag: "small",
    });
  }
  gadget({
    kind: "poolBalls",
    x: x(5.15),
    y: 0.82,
    z: z(4.55),
    level: 2,
    tag: "small",
  });

  // The television and its sofa: the sofa takes two people (the videogame).
  const tvZ = z(5.45);
  prop({
    model: "cabinetTelevision",
    x: x(1.6),
    z: tvZ,
    tag: "lounge",
    solid: true,
  });
  prop({
    model: "televisionModern",
    x: x(1.6),
    y: 0.62,
    z: tvZ,
    tag: "small",
  });
  gadget({
    kind: "tvScreen",
    x: x(1.6),
    y: 0.62 + 0.52,
    z: round3(tvZ + 0.14),
    tag: "small",
  });
  gadget({
    kind: "console",
    x: x(2.2),
    y: 0.62,
    z: round3(tvZ + 0.05),
    level: 2,
    tag: "small",
  });
  prop({
    model: "loungeSofa",
    x: x(1.6),
    z: z(7.0),
    ry: PI,
    tone: "teal",
    tag: "seat",
    solid: true,
  });
  prop({
    model: "pillow",
    x: x(0.95),
    y: 0.4,
    z: z(7.05),
    ry: PI + 0.35,
    tone: "mustard",
    level: 2,
    tag: "lounge",
  });
  prop({
    model: "pillowBlue",
    x: x(2.25),
    y: 0.4,
    z: z(7.05),
    ry: PI - 0.3,
    level: 3,
    tag: "lounge",
  });

  // The rest of the back of the room: shelves, a plant and a speaker.
  for (const u of [3.9, 4.8]) {
    prop({
      model: "bookcaseOpen",
      x: x(u),
      z: z(7.45),
      ry: PI,
      level: 2,
      tag: "decor",
      solid: true,
    });
  }
  prop({
    model: "pottedPlant",
    x: x(6.1),
    z: z(7.2),
    sx: 1.1,
    sy: 1.1,
    sz: 1.1,
    tag: "decor",
    sway: true,
    solid: true,
  });
  prop({
    model: "speaker",
    x: x(5.4),
    z: z(7.3),
    level: 2,
    tag: "decor",
    solid: true,
  });

  const points: ActivityPoint[] = [
    makePoint("games", "pingpong", "stand", true, [
      { at: pt(1.6, 1.08), facing: face(0, 1) },
      { at: pt(1.6, 4.77), facing: face(0, -1) },
    ]),
    makePoint("games", "foosball", "stand", true, [
      { at: pt(4.6, 1.15), facing: face(0, 1) },
      { at: pt(4.6, 2.85), facing: face(0, -1) },
    ]),
    makePoint("games", "pool", "stand", true, [
      { at: pt(4.6, 3.45), facing: face(0, 1) },
      { at: pt(4.6, 5.65), facing: face(0, -1) },
    ]),
    makePoint("games", "console", "sit", true, [
      { at: pt(1.1, 7.0), facing: face(0, -1) },
      { at: pt(2.1, 7.0), facing: face(0, -1) },
    ]),
  ];

  const { chain: spine, joins } = entrance(
    b,
    rest,
    0.35,
    6.22,
    [0.35, 1.6, 2.85, 6.22],
  );
  const chains: Spot[][] = [
    spine,
    // Left side of the ping-pong table, then down to the sofa.
    [pt(0.35, SPINE_V), pt(0.35, 4.77), pt(0.35, 6.15)],
    // The aisle between the ping-pong table and the other two games.
    [
      pt(2.85, SPINE_V),
      pt(2.85, 1.15),
      pt(2.85, 2.85),
      pt(2.85, 3.45),
      pt(2.85, 4.77),
      pt(2.85, 6.15),
    ],
    // Right side of the pool table.
    [pt(6.22, SPINE_V), pt(6.22, 5.65)],
    [pt(1.6, SPINE_V), pt(1.6, 1.08)],
    [pt(2.85, 1.15), pt(4.6, 1.15)],
    [pt(2.85, 2.85), pt(4.6, 2.85)],
    [pt(2.85, 3.45), pt(4.6, 3.45)],
    [pt(4.6, 5.65), pt(6.22, 5.65)],
    [pt(0.35, 4.77), pt(1.6, 4.77), pt(2.85, 4.77)],
    [pt(0.35, 6.15), pt(1.1, 6.15), pt(2.1, 6.15), pt(2.85, 6.15)],
    // The two seats of the sofa hang from the row in front of it.
    [pt(1.1, 6.15), pt(1.1, 7.0)],
    [pt(2.1, 6.15), pt(2.1, 7.0)],
  ];
  return { points, props, gadgets, chains, joins };
}

function kitchen(
  b: Builder,
  rest: RestStation,
): {
  points: ActivityPoint[];
  props: Prop[];
  gadgets: Gadget[];
  chains: Spot[][];
  joins: [Spot, Spot][];
} {
  const { pt, x, z } = b;
  const props: Prop[] = [];
  const gadgets: Gadget[] = [];
  const prop = (p: Omit<Prop, "level"> & { level?: Prop["level"] }) =>
    props.push({ level: 1, ...p });
  const gadget = (g: Omit<Gadget, "level"> & { level?: Gadget["level"] }) =>
    gadgets.push({ level: 1, ...g });
  const WEST = -PI / 2;

  // The counter run along the right wall, facing west: fridge, coffee, stove, sink, microwave, toaster.
  const top = 0.9;
  prop({
    model: "kitchenFridgeLarge",
    x: x(5.095),
    z: z(1.62),
    ry: WEST,
    tag: "pantry",
    solid: true,
  });
  const run: { model: Prop["model"]; v: number }[] = [
    { model: "kitchenCabinet", v: 2.57 },
    { model: "kitchenStoveElectric", v: 3.43 },
    { model: "kitchenSink", v: 4.29 },
    { model: "kitchenCabinet", v: 5.15 },
    { model: "kitchenCabinet", v: 6.01 },
  ];
  for (const unit of run) {
    prop({
      model: unit.model,
      x: x(5.05),
      z: z(unit.v),
      ry: WEST,
      tag: "pantry",
      solid: true,
    });
  }
  prop({
    model: "kitchenCoffeeMachine",
    x: x(5.05),
    y: top,
    z: z(2.57),
    ry: WEST,
    tag: "small",
  });
  prop({
    model: "kitchenMicrowave",
    x: x(5.05),
    y: top,
    z: z(5.15),
    ry: WEST,
    level: 2,
    tag: "small",
  });
  prop({
    model: "toaster",
    x: x(5.05),
    y: top,
    z: z(6.01),
    ry: WEST,
    level: 3,
    tag: "small",
  });

  // The dining table with four chairs.
  prop({
    model: "table",
    x: x(2.1),
    z: z(3.85),
    tag: "pantry",
    solid: true,
  });
  for (const [u, v, ry] of [
    [1.6, 3.2, 0],
    [2.6, 3.2, 0],
    [1.6, 4.5, PI],
    [2.6, 4.5, PI],
  ] as const) {
    prop({
      model: "chair",
      x: x(u),
      z: z(v),
      ry,
      tag: "seat",
      solid: true,
    });
  }
  // Plates and cups at each place and a bowl in the middle (high quality).
  for (const [u, v] of [
    [1.6, 3.62],
    [2.6, 3.62],
    [1.6, 4.08],
    [2.6, 4.08],
  ] as const) {
    gadget({
      kind: "plate",
      x: x(u),
      y: 0.65,
      z: z(v),
      level: 3,
      tag: "small",
    });
    gadget({
      kind: "cup",
      x: x(u + 0.24),
      y: 0.65,
      z: z(v),
      level: 3,
      tag: "small",
    });
  }
  gadget({
    kind: "bowl",
    x: x(2.1),
    y: 0.65,
    z: z(3.85),
    level: 3,
    tag: "small",
  });

  // The front of the room: a side table with books, a plant and the bin.
  prop({
    model: "sideTable",
    x: x(1.2),
    z: z(7.4),
    ry: PI,
    level: 2,
    tag: "decor",
    solid: true,
  });
  prop({
    model: "books",
    x: x(0.9),
    y: 0.77,
    z: z(7.4),
    ry: PI,
    level: 3,
    tag: "small",
  });
  prop({
    model: "pottedPlant",
    x: x(0.5),
    z: z(6.9),
    sx: 1.1,
    sy: 1.1,
    sz: 1.1,
    tag: "decor",
    sway: true,
    solid: true,
  });
  prop({
    model: "trashcan",
    x: x(4.2),
    z: z(7.1),
    level: 2,
    tag: "pantry",
    solid: true,
  });

  const points: ActivityPoint[] = [
    makePoint("kitchen", "fridge", "stand", false, [
      { at: pt(4.15, 1.62), facing: face(1, 0) },
    ]),
    makePoint("kitchen", "counter", "stand", false, [
      { at: pt(4.15, 2.57), facing: face(1, 0) },
      { at: pt(4.15, 4.29), facing: face(1, 0) },
    ]),
    makePoint("kitchen", "dining", "sit", false, [
      { at: pt(1.6, 3.2), facing: face(0, 1) },
      { at: pt(2.6, 3.2), facing: face(0, 1) },
      { at: pt(1.6, 4.5), facing: face(0, -1) },
      { at: pt(2.6, 4.5), facing: face(0, -1) },
    ]),
  ];

  const { chain: spine, joins } = entrance(b, rest, 0.4, 4.15, [0.4, 4.15]);
  const chains: Spot[][] = [
    spine,
    [pt(0.4, SPINE_V), pt(0.4, 2.57), pt(0.4, 5.13)],
    [
      pt(4.15, SPINE_V),
      pt(4.15, 1.62),
      pt(4.15, 2.57),
      pt(4.15, 4.29),
      pt(4.15, 5.13),
    ],
    [pt(0.4, 2.57), pt(1.6, 2.57), pt(2.6, 2.57), pt(4.15, 2.57)],
    [pt(0.4, 5.13), pt(1.6, 5.13), pt(2.6, 5.13), pt(4.15, 5.13)],
    // The four seats hang from the rows north and south of the table.
    [pt(1.6, 2.57), pt(1.6, 3.2)],
    [pt(2.6, 2.57), pt(2.6, 3.2)],
    [pt(1.6, 5.13), pt(1.6, 4.5)],
    [pt(2.6, 5.13), pt(2.6, 4.5)],
  ];
  return { points, props, gadgets, chains, joins };
}

/**
 * The rooms for a rest area `rest` in an office that is `2 * halfX` wide. The
 * game room takes the left edge and the kitchen the right edge; what is left
 * between them, when there is room for it, goes to the lounge.
 */
export function buildActivities(rest: RestStation, halfX: number): Activities {
  const top = rest.furnitureZ;
  const depth = rest.furnitureDepth;
  const gameLeft = -halfX + ROOM_EDGE;
  const kitchenLeft = halfX - ROOM_EDGE - KITCHEN_WIDTH;
  const game = frame(gameLeft, top, GAME_ROOM_WIDTH, depth);
  const kit = frame(kitchenLeft, top, KITCHEN_WIDTH, depth);
  const g = gameRoom(game, rest);
  const k = kitchen(kit, rest);
  const gapFrom = gameLeft + GAME_ROOM_WIDTH + GAP_MARGIN;
  const gapTo = kitchenLeft - GAP_MARGIN;
  const room = (
    id: ActivityRoomId,
    b: Builder,
  ): { room: ActivityRoom; floor: FloorPatch } => {
    const floorDepth = depth + 0.2;
    const cx = b.f.left + b.f.width / 2;
    return {
      room: {
        id,
        x: cx,
        z: top + floorDepth / 2,
        width: b.f.width,
        depth: floorDepth,
      },
      floor: {
        kind: id === "games" ? "gameFloor" : "kitchenFloor",
        x: cx,
        z: top + floorDepth / 2,
        width: b.f.width,
        depth: floorDepth,
      },
    };
  };
  const gr = room("games", game);
  const kr = room("kitchen", kit);
  const decal = (text: string, color: number, b: Builder): FloorDecal => ({
    text,
    color,
    x: b.f.left + b.f.width / 2,
    z: top + 0.3,
    width: 2.2,
    depth: 0.55,
  });
  return {
    rooms: [gr.room, kr.room],
    points: [...g.points, ...k.points],
    props: [...g.props, ...k.props],
    gadgets: [...g.gadgets, ...k.gadgets],
    floors: [gr.floor, kr.floor],
    decals: [
      decal("GAME ROOM", 0x6ea8ff, game),
      decal("KITCHEN", 0xf2b134, kit),
    ],
    network: {
      chains: [...g.chains, ...k.chains],
      joins: [...g.joins, ...k.joins],
    },
    gap: gapTo - gapFrom >= MIN_GAP ? { from: gapFrom, to: gapTo } : null,
  };
}

/** Who holds which spot: spot id to the id of the person. */
export type Occupancy = Map<string, string>;

/**
 * Gives `who` a place at `point` (CA4): the one they already hold there, else the
 * lowest free one, else `null` because the point is full. Nobody is ever given a
 * place somebody else holds. A person that holds a place at another point keeps
 * it too: release it first (`releaseSpots`) when moving them.
 */
export function claimSpot(
  occupancy: Occupancy,
  point: ActivityPoint,
  who: string,
): ActivitySpot | null {
  const own = point.spots.find((s) => occupancy.get(s.id) === who);
  if (own) return own;
  const free = point.spots.find((s) => !occupancy.has(s.id));
  if (!free) return null;
  occupancy.set(free.id, who);
  return free;
}

/** Frees every place `who` holds. */
export function releaseSpots(occupancy: Occupancy, who: string): void {
  for (const [spot, holder] of [...occupancy]) {
    if (holder === who) occupancy.delete(spot);
  }
}

/** How many places of `point` are free. */
export function freeSpots(occupancy: Occupancy, point: ActivityPoint): number {
  return point.spots.filter((s) => !occupancy.has(s.id)).length;
}

/** The point with this id, if it exists. */
export function pointById(
  activities: Activities,
  id: string,
): ActivityPoint | undefined {
  return activities.points.find((p) => p.id === id);
}
