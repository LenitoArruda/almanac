import type { FloorDecal } from "./activities";
import { SEAT_OFFSET, type OfficeLayout } from "./layout";
import { LOUNGE_DEPTH, serviceObstacles, type Footprint } from "./stations";

/**
 * Where everything in the office stands (spec 031), pure: no Three.js. The
 * engine turns this plan into merged meshes (a Kenney model when it loaded, a
 * procedural piece otherwise), and the tests walk it against the corridors of
 * the routing, so no piece of furniture can end up in the way (CA2).
 *
 * Conventions: Kenney models face +z and rest on the floor around their centre.
 * `ry = Math.PI` turns a piece to face -z (the back wall).
 */

/** The Kenney Furniture Kit files the office uses (about 0.5 MB of the 2.3 MB kit). The ping-pong, foosball and pool tables are built in code (see `Gadget`). */
export const KIT_MODELS = [
  "desk",
  "chairDesk",
  "computerScreen",
  "computerKeyboard",
  "computerMouse",
  "laptop",
  "lampSquareTable",
  "lampRoundTable",
  "books",
  "plantSmall1",
  "plantSmall2",
  "plantSmall3",
  "pottedPlant",
  "bookcaseClosed",
  "bookcaseClosedWide",
  "bookcaseOpen",
  "lampRoundFloor",
  "lampSquareFloor",
  "coatRackStanding",
  "trashcan",
  "speaker",
  "cardboardBoxClosed",
  "cabinetTelevision",
  "televisionModern",
  "loungeSofa",
  "loungeChair",
  "tableCoffee",
  "sideTable",
  "pillow",
  "pillowBlue",
  "kitchenCabinet",
  "kitchenSink",
  "kitchenFridgeLarge",
  "kitchenCoffeeMachine",
  "kitchenMicrowave",
  "toaster",
  "kitchenStoveElectric",
  "table",
  "chair",
] as const;

export type ModelName = (typeof KIT_MODELS)[number];

/** Size [width, height, depth] in metres after the kit scale, measured from the files. */
export const MODEL_SIZE: Record<ModelName, readonly [number, number, number]> =
  {
    desk: [1.47, 0.77, 0.78],
    chairDesk: [0.67, 1.22, 0.63],
    computerScreen: [0.79, 0.59, 0.21],
    computerKeyboard: [0.56, 0.06, 0.24],
    computerMouse: [0.1, 0.05, 0.17],
    laptop: [0.53, 0.32, 0.48],
    lampSquareTable: [0.24, 0.58, 0.24],
    lampRoundTable: [0.3, 0.63, 0.35],
    books: [0.3, 0.21, 0.19],
    plantSmall1: [0.19, 0.28, 0.19],
    plantSmall2: [0.19, 0.28, 0.19],
    plantSmall3: [0.2, 0.29, 0.17],
    pottedPlant: [0.42, 1.31, 0.48],
    bookcaseClosed: [0.8, 1.7, 0.5],
    bookcaseClosedWide: [1.6, 1.58, 0.5],
    bookcaseOpen: [0.8, 1.76, 0.5],
    lampRoundFloor: [0.3, 1.72, 0.35],
    lampSquareFloor: [0.24, 1.72, 0.24],
    coatRackStanding: [0.55, 1.54, 0.55],
    trashcan: [0.42, 0.86, 0.47],
    speaker: [0.3, 1.27, 0.3],
    cardboardBoxClosed: [0.42, 0.56, 0.42],
    cabinetTelevision: [1.6, 0.62, 0.5],
    televisionModern: [1.37, 0.91, 0.26],
    loungeSofa: [1.96, 0.92, 0.82],
    loungeChair: [0.98, 0.92, 0.82],
    tableCoffee: [1.32, 0.46, 0.8],
    sideTable: [1.07, 0.77, 0.44],
    pillow: [0.46, 0.44, 0.18],
    pillowBlue: [0.46, 0.26, 0.13],
    kitchenCabinet: [0.86, 0.9, 0.9],
    kitchenSink: [0.86, 0.98, 0.9],
    kitchenFridgeLarge: [1.04, 1.84, 0.81],
    kitchenCoffeeMachine: [0.38, 0.35, 0.48],
    kitchenMicrowave: [0.58, 0.36, 0.46],
    toaster: [0.38, 0.26, 0.2],
    kitchenStoveElectric: [0.86, 0.9, 0.9],
    table: [1.68, 0.65, 0.89],
    chair: [0.4, 0.94, 0.4],
  };

/** Fabric colours the Kenney `carpet` material can take, so the sofas are not all one red. */
export type Tone = "teal" | "coral" | "navy" | "mustard" | "sage";

/** What the piece is for, so the tests (and the screens) can find it. */
export type PropTag =
  | "desk"
  | "chair"
  | "monitor"
  | "keyboard"
  | "bench"
  | "manager"
  | "lounge"
  | "pantry"
  | "decor"
  | "small"
  /** A seat that a person sits on (spec 036): a sofa or a dining chair; routes end inside it. */
  | "seat"
  /** A game table (spec 036). */
  | "game";

/** Quality level of the pieces: 1 always, 2 from medium, 3 only on high. */
export type PropLevel = 1 | 2 | 3;

export type Prop = {
  model: ModelName;
  x: number;
  y?: number;
  z: number;
  ry?: number;
  sx?: number;
  sy?: number;
  sz?: number;
  level: PropLevel;
  tag: PropTag;
  tone?: Tone;
  /** The leaves move gently (plants), unless the user asks for reduced motion. */
  sway?: boolean;
  /** Stands on the floor and takes room: it counts as an obstacle. */
  solid?: boolean;
};

export type FloorKind =
  | "deskRug"
  | "toolsFloor"
  | "managerFloor"
  | "loungeFloor"
  | "gameFloor"
  | "kitchenFloor";

export type FloorPatch = {
  kind: FloorKind;
  x: number;
  z: number;
  width: number;
  depth: number;
};

export type Zone = {
  id: "work" | "tools" | "manager" | "rest" | "games" | "kitchen";
  x: number;
  z: number;
  width: number;
  depth: number;
};

/**
 * A piece built in code (spec 036) because the Kenney kit has no such model: the
 * game tables, the lit screen of the television, a console and the small things
 * on the tables. Sizes are [width, height, depth] in metres, facing +z like the
 * kit models; the footprint of a solid one follows its turn.
 */
export type GadgetKind =
  | "pingPong"
  | "foosball"
  | "pool"
  | "tvScreen"
  | "console"
  | "ball"
  | "paddle"
  | "poolBalls"
  | "plate"
  | "cup"
  | "bowl";

export const GADGET_SIZE: Record<
  GadgetKind,
  readonly [number, number, number]
> = {
  pingPong: [1.52, 0.76, 2.74],
  foosball: [1.4, 0.86, 0.75],
  pool: [2.4, 0.82, 1.3],
  tvScreen: [1.2, 0.66, 0.01],
  console: [0.3, 0.06, 0.22],
  ball: [0.04, 0.04, 0.04],
  paddle: [0.15, 0.02, 0.17],
  poolBalls: [0.3, 0.06, 0.3],
  plate: [0.2, 0.02, 0.2],
  cup: [0.07, 0.09, 0.07],
  bowl: [0.26, 0.12, 0.26],
};

export type Gadget = {
  kind: GadgetKind;
  x: number;
  y?: number;
  z: number;
  ry?: number;
  level: PropLevel;
  tag: PropTag;
  /** Stands on the floor and takes room: it counts as an obstacle. */
  solid?: boolean;
};

export type WindowPlan = { x: number; width: number };

export type ScenePlan = {
  props: Prop[];
  /** Pieces built in code: the game tables, the lit TV screen and the small things (spec 036). */
  gadgets: Gadget[];
  /** Signs painted on the floor at the entrance of the rooms (spec 036). */
  decals: FloorDecal[];
  floors: FloorPatch[];
  zones: Zone[];
  windows: WindowPlan[];
  /** Spans of the back wall left free (between the stations and the cooler): shelves and art go there. */
  wallSpans: { from: number; to: number }[];
};

/** Height of the walls and of the windows' middle, shared by the plan and the builder. */
export const WALL_HEIGHT = 4;
/** The windows sit above the zone signs and the pictures (2.3 m), so nothing hangs in front of them. */
export const WINDOW_Y = 3.1;
export const WINDOW_W = 2.9;
export const WINDOW_H = 1.3;
/** Where the water cooler stands against the back wall (see `furniture.ts`). */
export const COOLER_X_FROM_RIGHT = 2.2;

const PI = Math.PI;

/** Small, stable yaw per desk so a long row of chairs does not look cloned. */
const chairYaw = (index: number) => (((index * 37) % 7) - 3) * 0.03;

/** The pieces on and around one desk. */
function deskProps(x: number, z: number, index: number): Prop[] {
  const out: Prop[] = [];
  const add = (p: Omit<Prop, "level"> & { level?: PropLevel }) =>
    out.push({ level: 1, ...p });
  // The desk is stretched a bit: wide enough for two arms of work, as in 027.
  add({
    model: "desk",
    x,
    z,
    ry: PI,
    sx: 1.7,
    sz: 1.3,
    tag: "desk",
    solid: true,
  });
  add({
    model: "chairDesk",
    x,
    z: z + SEAT_OFFSET,
    ry: chairYaw(index),
    tag: "chair",
    solid: true,
  });
  add({
    model: "computerScreen",
    x,
    y: MODEL_SIZE.desk[1],
    z: z + 0.2,
    ry: PI,
    sx: 1.2,
    sy: 1.2,
    sz: 1.2,
    tag: "monitor",
  });
  add({
    model: "computerKeyboard",
    x: x - 0.05,
    y: MODEL_SIZE.desk[1],
    z: z - 0.18,
    ry: PI,
    tag: "keyboard",
  });
  add({
    model: "computerMouse",
    x: x + 0.62,
    y: MODEL_SIZE.desk[1],
    z: z - 0.18,
    ry: PI,
    level: 3,
    tag: "small",
  });
  const top = MODEL_SIZE.desk[1];
  // Desk accessories rotate through three sets, so neighbours differ.
  switch (index % 3) {
    case 0:
      add({
        model: "lampSquareTable",
        x: x + 1.0,
        y: top,
        z: z + 0.25,
        ry: PI + 0.4,
        level: 2,
        tag: "small",
      });
      add({
        model: "books",
        x: x - 0.98,
        y: top,
        z: z + 0.22,
        ry: PI,
        level: 3,
        tag: "small",
      });
      break;
    case 1:
      add({
        model: "plantSmall1",
        x: x + 1.0,
        y: top,
        z: z + 0.2,
        sx: 1.6,
        sy: 1.6,
        sz: 1.6,
        level: 2,
        tag: "small",
      });
      add({
        model: "laptop",
        x: x - 0.9,
        y: top,
        z: z - 0.02,
        ry: PI + 0.5,
        level: 2,
        tag: "small",
      });
      break;
    default:
      add({
        model: "lampRoundTable",
        x: x - 1.0,
        y: top,
        z: z + 0.25,
        ry: PI - 0.3,
        level: 2,
        tag: "small",
      });
      add({
        model: "plantSmall3",
        x: x + 0.98,
        y: top,
        z: z + 0.2,
        sx: 1.6,
        sy: 1.6,
        sz: 1.6,
        level: 2,
        tag: "small",
      });
  }
  return out;
}

/** Fills `[from, to]` left to right with pieces of the given widths, cycling the list. */
function fillRow<T extends { w: number }>(
  from: number,
  to: number,
  cycle: readonly T[],
  gap: number,
): { item: T; x: number }[] {
  const out: { item: T; x: number }[] = [];
  let cursor = from;
  for (let i = 0; i < 40; i += 1) {
    const item = cycle[i % cycle.length];
    if (!item) break;
    if (cursor + item.w > to + 1e-6) break;
    out.push({ item, x: cursor + item.w / 2 });
    cursor += item.w + gap;
  }
  return out;
}

/**
 * The band in front of the rest spots (spec 036): the game room and the kitchen
 * (see `activities.ts`) and, in a wide office, the lounge of spec 031 in the gap
 * between them: sofas facing the office, a coffee table each, a plant and shelves.
 */
function restProps(layout: OfficeLayout): {
  props: Prop[];
  gadgets: Gadget[];
  decals: FloorDecal[];
  floors: FloorPatch[];
  zones: Zone[];
} {
  const { rest } = layout.service;
  const { activities } = layout;
  const { minX, maxX } = layout.bounds;
  const z0 = rest.furnitureZ;
  const zEnd = z0 + rest.furnitureDepth;
  const props: Prop[] = [...activities.props];
  const add = (p: Omit<Prop, "level"> & { level?: PropLevel }) =>
    props.push({ level: 1, ...p });
  const floors: FloorPatch[] = [];
  const zones: Zone[] = [];

  // The carpet under the rest spots and the gap between the rooms.
  const plazaTop = (rest.slots[0]?.z ?? z0) - 0.6;
  floors.push({
    kind: "loungeFloor",
    x: (minX + maxX) / 2,
    z: (plazaTop + z0) / 2,
    width: maxX - minX - 0.4,
    depth: z0 - plazaTop,
  });
  zones.push({
    id: "rest",
    x: (minX + maxX) / 2,
    z: (plazaTop + z0) / 2,
    width: maxX - minX,
    depth: z0 - plazaTop,
  });
  floors.push(...activities.floors);
  for (const room of activities.rooms) {
    zones.push({
      id: room.id,
      x: room.x,
      z: room.z,
      width: room.width,
      depth: room.depth,
    });
  }

  const gap = activities.gap;
  if (gap) {
    const z1 = z0 + LOUNGE_DEPTH;
    const loungeCycle = [
      { w: 1.96, kind: "sofa" as const },
      { w: 0.9, kind: "chair" as const },
    ];
    const sofaZ = z1 - 0.5;
    const from = gap.from + 0.1;
    const used = fillRow(from, gap.to, loungeCycle, 0.55);
    // Centre the row in the gap.
    const first = used[0];
    const last = used[used.length - 1];
    const shift =
      first && last
        ? (gap.from + gap.to) / 2 -
          (first.x - first.item.w / 2 + last.x + last.item.w / 2) / 2
        : 0;
    used.forEach(({ item, x: x0 }, i) => {
      const x = x0 + shift;
      if (item.kind === "sofa") {
        add({
          model: "loungeSofa",
          x,
          z: sofaZ,
          ry: PI,
          tone: i % 4 === 0 ? "teal" : "coral",
          tag: "lounge",
          solid: true,
        });
        add({
          model: "pillow",
          x: x - 0.55,
          y: 0.4,
          z: sofaZ - 0.05,
          ry: PI + 0.35,
          tone: "mustard",
          level: 2,
          tag: "lounge",
        });
        add({
          model: "pillowBlue",
          x: x + 0.58,
          y: 0.4,
          z: sofaZ - 0.05,
          ry: PI - 0.3,
          level: 3,
          tag: "lounge",
        });
        add({
          model: "tableCoffee",
          x,
          z: sofaZ - 1.2,
          ry: PI,
          level: 2,
          tag: "lounge",
          solid: true,
        });
      } else {
        add({
          model: "loungeChair",
          x,
          z: sofaZ,
          ry: PI + 0.35,
          tone: "navy",
          tag: "lounge",
          solid: true,
        });
      }
    });
    // The back of the gap: a few shelves, well apart, against the front edge.
    fillRow(from, gap.to, [{ w: 0.8 }], 2.2).forEach(({ x }) => {
      add({
        model: "bookcaseOpen",
        x: x + shift,
        z: zEnd - 0.35,
        ry: PI,
        level: 2,
        tag: "decor",
        solid: true,
      });
    });
    floors.push({
      kind: "loungeFloor",
      x: (gap.from + gap.to) / 2,
      z: (z0 + zEnd + 0.2) / 2,
      width: gap.to - gap.from + 0.5,
      depth: zEnd + 0.2 - z0,
    });
  }
  return {
    props,
    gadgets: [...activities.gadgets],
    decals: [...activities.decals],
    floors,
    zones,
  };
}

/** The tools station and the manager desk (the furniture stays inside `serviceObstacles`). */
function serviceProps(layout: OfficeLayout): Prop[] {
  const { tools, manager } = layout.service;
  const out: Prop[] = [];
  const add = (p: Omit<Prop, "level"> & { level?: PropLevel }) =>
    out.push({ level: 1, ...p });
  const top = MODEL_SIZE.desk[1];
  // Workbench: two desks side by side, stretched to the 3.2 x 1.1 footprint of 028.
  for (const side of [-1, 1]) {
    add({
      model: "desk",
      x: tools.x + side * (tools.width / 4),
      z: tools.z,
      sx: tools.width / 2 / MODEL_SIZE.desk[0],
      sz: tools.depth / MODEL_SIZE.desk[2],
      tag: "bench",
    });
  }
  for (const dx of [-0.8, 0.8]) {
    add({
      model: "computerScreen",
      x: tools.x + dx,
      y: top,
      z: tools.z - 0.2,
      sx: 1.25,
      sy: 1.25,
      sz: 1.25,
      tag: "monitor",
    });
    add({
      model: "computerKeyboard",
      x: tools.x + dx,
      y: top,
      z: tools.z + 0.22,
      level: 2,
      tag: "small",
    });
  }
  add({
    model: "cardboardBoxClosed",
    x: tools.x + 0.05,
    y: top,
    z: tools.z - 0.12,
    ry: 0.3,
    level: 2,
    tag: "small",
  });
  add({
    model: "speaker",
    x: tools.x - 1.35,
    z: tools.z + 0.85,
    level: 2,
    tag: "decor",
  });
  // Manager desk, with its two monitors turned towards the lane.
  add({
    model: "desk",
    x: manager.x,
    z: manager.z,
    ry: PI,
    sx: manager.width / MODEL_SIZE.desk[0],
    sz: manager.depth / MODEL_SIZE.desk[2],
    tag: "manager",
  });
  for (const dx of [-0.6, 0.6]) {
    add({
      model: "computerScreen",
      x: manager.x + dx,
      y: top,
      z: manager.z - 0.15,
      sx: 1.25,
      sy: 1.25,
      sz: 1.25,
      tag: "monitor",
    });
  }
  add({
    model: "lampSquareTable",
    x: manager.x - 1.0,
    y: top,
    z: manager.z + 0.25,
    ry: 0.5,
    level: 2,
    tag: "small",
  });
  add({
    model: "laptop",
    x: manager.x + 0.1,
    y: top,
    z: manager.z + 0.22,
    ry: PI + 0.2,
    level: 2,
    tag: "small",
  });
  add({
    model: "chairDesk",
    x: manager.x,
    z: manager.z - manager.depth / 2 - 0.55,
    tone: "navy",
    tag: "manager",
  });
  add({
    model: "lampRoundFloor",
    x: manager.x + manager.width / 2 + 0.6,
    z: manager.z + 0.1,
    level: 2,
    tag: "decor",
    solid: true,
  });
  return out;
}

/** Decorations along the walls and in the corners. */
function decorProps(layout: OfficeLayout): {
  props: Prop[];
  wallSpans: { from: number; to: number }[];
} {
  const { minX, maxX, minZ, maxZ } = layout.bounds;
  const { tools, manager } = layout.service;
  const props: Prop[] = [];
  const add = (p: Omit<Prop, "level"> & { level?: PropLevel }) =>
    props.push({ level: 1, ...p });
  const corner = (x: number, z: number, scale: number) =>
    add({
      model: "pottedPlant",
      x,
      z,
      sx: scale,
      sy: scale,
      sz: scale,
      tag: "decor",
      sway: true,
      solid: true,
    });
  corner(minX + 0.9, minZ + 1.0, 1.4);
  corner(maxX - 0.9, minZ + 1.0, 1.2);
  corner(minX + 0.6, maxZ - 0.9, 1.2);
  corner(maxX - 0.6, maxZ - 0.9, 1.3);
  const cz = (minZ + maxZ) / 2;
  for (const side of [-1, 1]) {
    add({
      model: "lampSquareFloor",
      x: side < 0 ? minX + 0.7 : maxX - 0.7,
      z: cz,
      level: 2,
      tag: "decor",
      solid: true,
    });
  }
  // The back wall: what the stations, the cooler and the corner plants leave free.
  const taken: [number, number][] = [
    [tools.x - tools.width / 2 - 1.4, tools.x + tools.width / 2 + 1.4],
    [manager.x - manager.width / 2 - 1.2, manager.x + manager.width / 2 + 1.4],
    [maxX - COOLER_X_FROM_RIGHT - 0.6, maxX - COOLER_X_FROM_RIGHT + 0.6],
    [minX, minX + 1.7],
    [maxX - 1.7, maxX],
  ];
  taken.sort((a, b) => a[0] - b[0]);
  const wallSpans: { from: number; to: number }[] = [];
  let cursor = minX;
  for (const [a, b] of taken) {
    if (a - cursor >= 0.9) wallSpans.push({ from: cursor, to: a });
    cursor = Math.max(cursor, b);
  }
  if (maxX - cursor >= 0.9) wallSpans.push({ from: cursor, to: maxX });
  for (const span of wallSpans) {
    const mid = (span.from + span.to) / 2;
    const room = span.to - span.from - 0.3;
    if (room >= 1.6) {
      add({
        model: "bookcaseClosedWide",
        x: mid,
        z: minZ + 0.27,
        tag: "decor",
        solid: true,
      });
    } else {
      add({
        model: room >= 0.8 ? "bookcaseOpen" : "bookcaseClosed",
        x: mid,
        z: minZ + 0.27,
        tag: "decor",
        solid: true,
      });
    }
    if (room >= 2.6) {
      add({
        model: "coatRackStanding",
        x: span.from + 0.5,
        z: minZ + 0.45,
        level: 2,
        tag: "decor",
        solid: true,
      });
    }
  }
  return { props, wallSpans };
}

/** Windows along the back wall: as many as fit, never over a station-wide span. */
function windowsFor(layout: OfficeLayout): WindowPlan[] {
  const { minX, maxX } = layout.bounds;
  const width = maxX - minX;
  const count = Math.max(2, Math.floor(width / 5.2));
  return Array.from({ length: count }, (_, i) => ({
    x: minX + ((i + 0.5) * width) / count,
    width: WINDOW_W,
  }));
}

export function buildScenePlan(layout: OfficeLayout): ScenePlan {
  const props: Prop[] = [];
  const floors: FloorPatch[] = [];
  const zones: Zone[] = [];
  for (const s of layout.stations) {
    props.push(...deskProps(s.x, s.z, s.index));
    floors.push({
      kind: "deskRug",
      x: s.x,
      z: s.z - 0.55,
      width: 3.9,
      depth: 4.4,
    });
  }
  const { tools, manager } = layout.service;
  const { minZ, minX, maxX } = layout.bounds;
  props.push(...serviceProps(layout));
  const rest = restProps(layout);
  props.push(...rest.props);
  floors.push(...rest.floors);
  zones.push(...rest.zones);
  const decor = decorProps(layout);
  props.push(...decor.props);

  const laneZ = layout.service.laneZ;
  for (const station of [tools, manager]) {
    const half = station.width / 2 + 0.9;
    const kind: FloorKind =
      station.id === "tools" ? "toolsFloor" : "managerFloor";
    floors.push({
      kind,
      x: station.x,
      z: (minZ + laneZ) / 2 - 0.1,
      width: station.id === "tools" ? 2 * half + 2.2 : 2 * half + 0.4,
      depth: laneZ - minZ - 0.2,
    });
    zones.push({
      id: station.id === "tools" ? "tools" : "manager",
      x: station.x,
      z: (minZ + laneZ) / 2,
      width: 2 * half,
      depth: laneZ - minZ,
    });
  }
  const firstDesk = layout.stations[0];
  const lastDesk = layout.stations[layout.stations.length - 1];
  if (firstDesk && lastDesk) {
    zones.push({
      id: "work",
      x: (minX + maxX) / 2,
      z: (firstDesk.z + lastDesk.z) / 2,
      width: maxX - minX,
      depth: lastDesk.z - firstDesk.z + 4.4,
    });
  }
  return {
    props,
    gadgets: rest.gadgets,
    decals: rest.decals,
    floors,
    zones,
    windows: windowsFor(layout),
    wallSpans: decor.wallSpans,
  };
}

/** The floor footprint of a piece, with its turn and stretch applied. */
export function footprintOf(prop: Prop): Footprint {
  const [w, , d] = MODEL_SIZE[prop.model];
  const sw = w * (prop.sx ?? 1);
  const sd = d * (prop.sz ?? 1);
  const c = Math.abs(Math.cos(prop.ry ?? 0));
  const s = Math.abs(Math.sin(prop.ry ?? 0));
  return {
    x: prop.x,
    z: prop.z,
    width: sw * c + sd * s,
    depth: sw * s + sd * c,
  };
}

/** The floor footprint of a piece built in code. */
export function gadgetFootprint(gadget: Gadget): Footprint {
  const [w, , d] = GADGET_SIZE[gadget.kind];
  const c = Math.abs(Math.cos(gadget.ry ?? 0));
  const s = Math.abs(Math.sin(gadget.ry ?? 0));
  return {
    x: gadget.x,
    z: gadget.z,
    width: w * c + d * s,
    depth: w * s + d * c,
  };
}

export type Obstacle = Footprint & { tag: PropTag | "service" | "cooler" };

/**
 * Everything that stands on the floor and takes room, desks and chairs
 * included, plus the furniture that `stations.ts` already declared and the
 * water cooler. Used by the routing tests to prove no corridor is blocked.
 */
export function officeObstacles(layout: OfficeLayout): Obstacle[] {
  const plan = buildScenePlan(layout);
  const out: Obstacle[] = [];
  for (const prop of plan.props) {
    if (!prop.solid) continue;
    out.push({ ...footprintOf(prop), tag: prop.tag });
  }
  for (const gadget of plan.gadgets) {
    if (!gadget.solid) continue;
    out.push({ ...gadgetFootprint(gadget), tag: gadget.tag });
  }
  for (const f of serviceObstacles(layout.service)) {
    out.push({ ...f, tag: "service" });
  }
  out.push({
    x: layout.bounds.maxX - COOLER_X_FROM_RIGHT,
    z: layout.bounds.minZ + 0.7,
    width: 0.6,
    depth: 0.6,
    tag: "cooler",
  });
  return out;
}
