import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  PointLight,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Material,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { SEAT_OFFSET, type OfficeLayout } from "../layout";
import {
  buildScenePlan,
  COOLER_X_FROM_RIGHT,
  MODEL_SIZE,
  WALL_HEIGHT,
  WINDOW_H,
  WINDOW_Y,
  type FloorPatch,
  type Prop,
  type PropLevel,
} from "../scene-plan";
import type { AmbientTargets, Swayer } from "./ambient";
import type { KitLibrary, KitModel } from "./kit";
import type { Palette, SceneTheme } from "./materials";
import type { OfficeMaterials } from "./office-materials";

/**
 * The static office (spec 031): floor, walls, windows, desks, chairs, the
 * lounge, the pantry and the decoration. Every piece comes from the scene plan
 * (`scene-plan.ts`) and is drawn from a Kenney model when the kit loaded, or
 * from an equivalent procedural piece when it did not (CA6). Everything that
 * never changes while the page is open is merged into one mesh per material, so
 * 30 desks cost a few dozen draw calls (CA5). Separate meshes are only the
 * screens (their colour follows the agent's state), the leaves of the plants
 * and the curtains (they sway).
 */

type Placement = {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
};

class MergeBin {
  private readonly bins = new Map<
    string,
    {
      material: Material;
      cast: boolean;
      receive: boolean;
      geometries: BufferGeometry[];
    }
  >();
  private readonly matrix = new Matrix4();

  add(
    geometry: BufferGeometry,
    material: Material,
    at: Placement = {},
    options: { cast?: boolean; receive?: boolean } = {},
  ): void {
    const cast = options.cast ?? true;
    const receive = options.receive ?? true;
    this.matrix.compose(
      new Vector3(at.x ?? 0, at.y ?? 0, at.z ?? 0),
      new Quaternion().setFromEuler(
        new Euler(at.rx ?? 0, at.ry ?? 0, at.rz ?? 0),
      ),
      new Vector3(at.sx ?? 1, at.sy ?? 1, at.sz ?? 1),
    );
    const placed = geometry.index ? geometry.toNonIndexed() : geometry;
    placed.applyMatrix4(this.matrix);
    // Merging needs the same attributes everywhere: keep only these three.
    for (const name of Object.keys(placed.attributes)) {
      if (name !== "position" && name !== "normal" && name !== "uv") {
        placed.deleteAttribute(name);
      }
    }
    if (placed !== geometry) geometry.dispose();
    const key = `${material.uuid}|${cast}|${receive}`;
    const bin = this.bins.get(key) ?? {
      material,
      cast,
      receive,
      geometries: [],
    };
    bin.geometries.push(placed);
    this.bins.set(key, bin);
  }

  build(): Group {
    const group = new Group();
    for (const bin of this.bins.values()) {
      const merged = mergeGeometries(bin.geometries, false);
      for (const g of bin.geometries) g.dispose();
      if (!merged) continue;
      const mesh = new Mesh(merged, bin.material);
      mesh.castShadow = bin.cast;
      mesh.receiveShadow = bin.receive;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
    return group;
  }
}

const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d);
const rbox = (w: number, h: number, d: number, r = 0.04) =>
  new RoundedBoxGeometry(
    w,
    h,
    d,
    3,
    Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3),
  );
const cyl = (rt: number, rb: number, h: number, seg = 16) =>
  new CylinderGeometry(rt, rb, h, seg);

/** Where a robot sits relative to its desk centre. */
export const SEAT_OFFSET_Z = SEAT_OFFSET;

export type DeskRig = {
  /** The monitor face: the content of the screen, tinted by the agent's state. */
  screen: MeshStandardMaterial;
  /** The status bar on the back of the monitor (what the camera sees), same colour. */
  bar: MeshStandardMaterial;
};

export type Furniture = {
  group: Group;
  desks: DeskRig[];
  ambient: AmbientTargets;
  /** Brightness of the lamps (the point lights of high quality) for the theme. */
  setTheme: (theme: SceneTheme) => void;
  dispose: () => void;
};

export type FurnitureOptions = {
  /** The loaded kit, or `null` while it loads or when it failed: pieces are procedural then. */
  kit: KitLibrary | null;
  /** 1 core pieces, 2 adds decoration, 3 adds the small things and the point lights. */
  level: PropLevel;
};

/** Where the screen panel sits on the Kenney monitor, per unit of scale. */
export const MONITOR = {
  panelW: 0.7,
  panelH: 0.43,
  panelY: 0.36,
  front: 0.1,
  back: 0.1,
  barY: 0.5,
};

/** Hash of a position into [0, 2π), so neighbouring plants sway out of step. */
const phaseOf = (x: number, z: number) =>
  Math.abs((Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * Math.PI * 2;

export function buildFurniture(
  layout: OfficeLayout,
  p: Palette,
  m: OfficeMaterials,
  options: FurnitureOptions,
): Furniture {
  const bin = new MergeBin();
  const plan = buildScenePlan(layout);
  const { minX, maxX, minZ, maxZ } = layout.bounds;
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const level = options.level;
  const kit = options.kit;
  const loose = new Group();
  const owned: BufferGeometry[] = [];
  const ambient: AmbientTargets = { plants: [], curtains: [], screens: [] };
  const lights: { light: PointLight; day: number; night: number }[] = [];

  const own = <T extends BufferGeometry>(g: T): T => {
    owned.push(g);
    return g;
  };

  // ---- shell: slab, floor, walls, windows ---------------------------------

  bin.add(
    box(width + 1.2, 0.5, depth + 1.2),
    p.slab,
    { x: cx, y: -0.27, z: cz },
    { cast: false },
  );
  const floor = new PlaneGeometry(width + 0.4, depth + 0.4);
  floor.rotateX(-Math.PI / 2);
  p.fitFloor(width + 0.4, depth + 0.4);
  bin.add(floor, p.floor, { x: cx, y: 0.002, z: cz }, { cast: false });
  bin.add(box(width + 0.6, 0.18, 0.2), p.wallTrim, {
    x: cx,
    y: 0.09,
    z: maxZ + 0.3,
  });

  // Back wall: paint, a wooden dado, a skirting and a cap rail.
  bin.add(box(width + 0.8, WALL_HEIGHT, 0.3), p.wall, {
    x: cx,
    y: WALL_HEIGHT / 2,
    z: minZ - 0.15,
  });
  bin.add(box(width + 0.8, 0.16, 0.36), p.wallTrim, {
    x: cx,
    y: 0.08,
    z: minZ - 0.15,
  });
  bin.add(
    box(width + 0.8, 1.0, 0.05),
    p.wood,
    { x: cx, y: 0.66, z: minZ + 0.02 },
    { cast: false },
  );
  bin.add(
    box(width + 0.8, 0.06, 0.09),
    p.wallTrim,
    { x: cx, y: 1.19, z: minZ + 0.04 },
    { cast: false },
  );

  const windowBottom = WINDOW_Y - WINDOW_H / 2;
  for (const w of plan.windows) {
    const fw = w.width;
    bin.add(
      box(fw + 0.3, WINDOW_H + 0.3, 0.08),
      p.wallTrim,
      { x: w.x, y: WINDOW_Y, z: minZ + 0.01 },
      { cast: false },
    );
    bin.add(
      new PlaneGeometry(fw, WINDOW_H),
      m.sky,
      { x: w.x, y: WINDOW_Y, z: minZ + 0.07 },
      { cast: false, receive: false },
    );
    for (const side of [-1, 1]) {
      bin.add(
        box(0.07, WINDOW_H, 0.06),
        p.wallTrim,
        { x: w.x + (side * fw) / 2, y: WINDOW_Y, z: minZ + 0.09 },
        { cast: false },
      );
    }
    bin.add(
      box(fw, 0.07, 0.06),
      p.wallTrim,
      { x: w.x, y: WINDOW_Y + WINDOW_H / 2, z: minZ + 0.09 },
      { cast: false },
    );
    bin.add(
      box(0.05, WINDOW_H, 0.04),
      p.wallTrim,
      { x: w.x, y: WINDOW_Y, z: minZ + 0.1 },
      { cast: false },
    );
    bin.add(
      box(fw, 0.05, 0.04),
      p.wallTrim,
      { x: w.x, y: WINDOW_Y, z: minZ + 0.1 },
      { cast: false },
    );
    // Sill.
    bin.add(box(fw + 0.4, 0.08, 0.28), p.wood, {
      x: w.x,
      y: windowBottom - 0.04,
      z: minZ + 0.14,
    });
  }

  // Side walls: a low wall with glass above it.
  for (const side of [-1, 1]) {
    const sx = side < 0 ? minX - 0.1 : maxX + 0.1;
    bin.add(box(0.2, 0.9, depth + 0.4), p.wall, { x: sx, y: 0.45, z: cz });
    bin.add(box(0.24, 0.06, depth + 0.4), p.wallTrim, {
      x: sx,
      y: 0.93,
      z: cz,
    });
    bin.add(
      box(0.06, 1.5, depth + 0.4),
      p.glass,
      { x: sx, y: 1.7, z: cz },
      { cast: false, receive: false },
    );
  }

  // ---- floors of the zones ------------------------------------------------

  const patch = (f: FloorPatch) => {
    const g = new PlaneGeometry(f.width, f.depth);
    g.rotateX(-Math.PI / 2);
    // One texture tile per 2 m; a rug shows its whole picture once.
    const uv = g.attributes.uv;
    const tileX = f.kind === "deskRug" ? 1 : f.width / 2;
    const tileZ = f.kind === "deskRug" ? 1 : f.depth / 2;
    if (uv) {
      for (let i = 0; i < uv.count; i += 1) {
        uv.setXY(i, uv.getX(i) * tileX, uv.getY(i) * tileZ);
      }
    }
    const y = f.kind === "deskRug" ? 0.012 : 0.007;
    bin.add(g, m.floor(f.kind), { x: f.x, y, z: f.z }, { cast: false });
  };
  for (const f of plan.floors) patch(f);

  // ---- pieces from the plan -----------------------------------------------

  const addSway = (
    object: Swayer["object"],
    list: Swayer[],
    amp: number,
    x: number,
    z: number,
  ) => list.push({ object, phase: phaseOf(x, z), amp });

  const placeKit = (prop: Prop, model: KitModel) => {
    const at: Placement = {
      x: prop.x,
      y: prop.y ?? 0,
      z: prop.z,
      ry: prop.ry ?? 0,
      sx: prop.sx ?? 1,
      sy: prop.sy ?? 1,
      sz: prop.sz ?? 1,
    };
    for (const part of model.parts) {
      const material = m.kit(part.material, prop.tone);
      if (prop.sway && part.material === "plant") {
        // The leaves are their own mesh inside a group at the plant's place, so they can sway.
        const holder = new Group();
        holder.position.set(at.x ?? 0, at.y ?? 0, at.z ?? 0);
        holder.rotation.y = at.ry ?? 0;
        holder.scale.set(at.sx ?? 1, at.sy ?? 1, at.sz ?? 1);
        const leaves = new Mesh(part.geometry.clone(), material);
        leaves.castShadow = true;
        holder.add(leaves);
        loose.add(holder);
        owned.push(leaves.geometry);
        addSway(leaves, ambient.plants, 0.035, prop.x, prop.z);
        continue;
      }
      bin.add(part.geometry.clone(), material, at, {
        cast: part.material !== "glass",
        receive: true,
      });
    }
  };

  /** The procedural stand-in for a piece: the same size and place, simpler shape (CA6). */
  const placeFallback = (prop: Prop) => {
    const [w0, h0, d0] = MODEL_SIZE[prop.model];
    const sx = prop.sx ?? 1;
    const sy = prop.sy ?? 1;
    const sz = prop.sz ?? 1;
    const w = w0 * sx;
    const h = h0 * sy;
    const d = d0 * sz;
    const ry = prop.ry ?? 0;
    const sin = Math.sin(ry);
    const cos = Math.cos(ry);
    const y0 = prop.y ?? 0;
    const at = (dx: number, y: number, dz: number): Placement => ({
      x: prop.x + dx * cos + dz * sin,
      y: y0 + y,
      z: prop.z - dx * sin + dz * cos,
      ry,
    });
    const fabric = m.kit("carpet", prop.tone ?? "teal");
    switch (prop.model) {
      case "desk": {
        bin.add(rbox(w, 0.07, d, 0.02), p.wood, at(0, h - 0.035, 0));
        for (const side of [-1, 1]) {
          bin.add(
            box(0.07, h - 0.07, d - 0.06),
            p.woodDark,
            at(side * (w / 2 - 0.05), (h - 0.07) / 2, 0),
          );
        }
        bin.add(
          box(w - 0.2, h * 0.5, 0.04),
          p.woodDark,
          at(0, h * 0.62, d / 2 - 0.05),
        );
        return;
      }
      case "chairDesk": {
        const seat = prop.tone ? fabric : p.fabric;
        bin.add(cyl(0.3, 0.3, 0.04, 5), p.plastic, at(0, 0.1, 0));
        bin.add(cyl(0.04, 0.04, 0.36), p.metal, at(0, 0.28, 0));
        bin.add(rbox(0.62, 0.12, 0.6, 0.05), seat, at(0, 0.48, 0));
        bin.add(rbox(0.6, 0.7, 0.09, 0.04), seat, at(0, 0.9, -0.3));
        return;
      }
      case "computerScreen": {
        bin.add(
          cyl(0.12 * sx, 0.14 * sx, 0.02 * sy, 14),
          p.plastic,
          at(0, 0.01 * sy, 0),
        );
        bin.add(cyl(0.025, 0.025, 0.16 * sy), p.plastic, at(0, 0.1 * sy, 0));
        bin.add(
          rbox(
            MONITOR.panelW * sx + 0.08,
            MONITOR.panelH * sy + 0.08,
            0.04 * sx,
            0.02,
          ),
          p.plastic,
          at(0, MONITOR.panelY * sy, 0),
        );
        return;
      }
      case "pottedPlant":
      case "plantSmall1":
      case "plantSmall2":
      case "plantSmall3": {
        const big = prop.model === "pottedPlant";
        const pot = big ? 0.2 : 0.07;
        bin.add(
          cyl(pot * sx, pot * 0.75 * sx, (big ? 0.34 : 0.1) * sy, 12),
          p.pot,
          at(0, (big ? 0.17 : 0.05) * sy, 0),
        );
        const ball = new SphereGeometry((big ? 0.34 : 0.1) * sx, 12, 9);
        if (prop.sway) {
          const holder = new Group();
          holder.position.set(prop.x, y0 + (big ? 0.7 : 0.16) * sy, prop.z);
          const leaves = new Mesh(ball, p.leaf);
          leaves.castShadow = true;
          holder.add(leaves);
          loose.add(holder);
          owned.push(ball);
          addSway(holder, ambient.plants, 0.035, prop.x, prop.z);
        } else {
          bin.add(ball, p.leaf, at(0, (big ? 0.7 : 0.16) * sy, 0));
        }
        return;
      }
      case "lampSquareTable":
      case "lampRoundTable":
      case "lampRoundFloor":
      case "lampSquareFloor": {
        bin.add(cyl(0.1, 0.12, 0.03, 12), p.plastic, at(0, 0.015, 0));
        bin.add(cyl(0.012, 0.012, h * 0.7, 6), p.metal, at(0, h * 0.35, 0));
        bin.add(
          cyl(w * 0.45, w * 0.6, h * 0.22, 14),
          p.lamp,
          at(0, h * 0.86, 0),
          {
            cast: false,
          },
        );
        return;
      }
      case "loungeSofa":
      case "loungeChair": {
        bin.add(rbox(w, 0.28, d, 0.06), fabric, at(0, 0.3, 0));
        bin.add(rbox(w, 0.5, 0.2, 0.06), fabric, at(0, 0.62, -d / 2 + 0.1));
        for (const side of [-1, 1]) {
          bin.add(
            rbox(0.16, 0.42, d, 0.05),
            fabric,
            at(side * (w / 2 - 0.08), 0.5, 0),
          );
        }
        bin.add(box(w - 0.1, 0.14, d - 0.1), p.woodDark, at(0, 0.07, 0));
        return;
      }
      case "bookcaseClosed":
      case "bookcaseClosedWide":
      case "bookcaseOpen": {
        bin.add(box(w, h, d), p.woodDark, at(0, h / 2, 0));
        bin.add(box(w - 0.1, 0.05, 0.02), p.paper, at(0, h * 0.7, d / 2));
        bin.add(box(w - 0.1, 0.05, 0.02), p.fabricAlt, at(0, h * 0.4, d / 2));
        return;
      }
      case "kitchenFridgeLarge":
        bin.add(rbox(w, h, d, 0.05), p.ceramic, at(0, h / 2, 0));
        return;
      default: {
        // Everything else is a plain box of the right size: counters, tables, boxes, small things.
        const material =
          prop.tag === "pantry" || prop.tag === "bench"
            ? p.ceramic
            : prop.tag === "lounge"
              ? p.woodDark
              : prop.tag === "small"
                ? p.plastic
                : p.wood;
        bin.add(rbox(w, h, d, 0.03), material, at(0, h / 2, 0));
      }
    }
  };

  for (const prop of plan.props) {
    if (prop.level > level) continue;
    const model = kit?.get(prop.model);
    if (model) placeKit(prop, model);
    else placeFallback(prop);
  }

  // Small things on the desks (high quality): a mug and some papers.
  if (level >= 3) {
    for (const s of layout.stations) {
      bin.add(cyl(0.05, 0.045, 0.1, 14), p.mug, {
        x: s.x + 0.4,
        y: 0.82,
        z: s.z + 0.12,
      });
      bin.add(
        box(0.34, 0.008, 0.46),
        p.paper,
        { x: s.x - 0.62, y: 0.774, z: s.z - 0.02, ry: 0.2 },
        { cast: false },
      );
    }
  }

  // Water cooler against the back wall (spec 028 keeps room for it).
  bin.add(rbox(0.6, 1.1, 0.6, 0.05), p.ceramic, {
    x: maxX - COOLER_X_FROM_RIGHT,
    y: 0.55,
    z: minZ + 0.7,
  });
  bin.add(
    cyl(0.2, 0.2, 0.5, 14),
    p.water,
    { x: maxX - COOLER_X_FROM_RIGHT, y: 1.35, z: minZ + 0.7 },
    { cast: false },
  );

  // ---- pictures, signs and boards -----------------------------------------

  const picture = (
    kind: string,
    w: number,
    h: number,
    pos: { x: number; y: number; z: number; ry?: number },
  ) => {
    const face = own(new PlaneGeometry(w, h));
    const mesh = new Mesh(face, m.picture(kind));
    mesh.position.set(pos.x, pos.y, pos.z);
    mesh.rotation.y = pos.ry ?? 0;
    mesh.receiveShadow = true;
    loose.add(mesh);
    const back = own(box(w + 0.12, h + 0.12, 0.04));
    const holder = new Mesh(back, m.boardFrame);
    holder.position.set(pos.x, pos.y, pos.z);
    holder.rotation.y = pos.ry ?? 0;
    // Behind the picture, along its own normal.
    holder.translateZ(-0.03);
    holder.castShadow = true;
    loose.add(holder);
  };

  const { tools, manager } = layout.service;
  for (const [text, station, color] of [
    ["TOOLS", tools, 0x3ed07a],
    ["MANAGER", manager, 0xf2b134],
  ] as const) {
    const plate = own(new PlaneGeometry(1.9, 0.48));
    const mesh = new Mesh(plate, m.sign(text, color));
    mesh.position.set(station.x, 2.0, minZ + 0.07);
    loose.add(mesh);
    bin.add(
      box(2.0, 0.58, 0.04),
      p.wallTrim,
      { x: station.x, y: 2.0, z: minZ + 0.035 },
      { cast: false },
    );
  }
  if (level >= 2) {
    const boardZ = minZ + 3.6;
    picture("whiteboard", 2.6, 1.3, {
      x: minX + 0.06,
      y: 1.7,
      z: boardZ,
      ry: Math.PI / 2,
    });
    picture("kanban", 2.6, 1.3, {
      x: maxX - 0.06,
      y: 1.7,
      z: boardZ,
      ry: -Math.PI / 2,
    });
    // The free spans of the back wall carry a picture each.
    plan.wallSpans.forEach((span, i) => {
      if (span.to - span.from < 1.4) return;
      picture(`art:${i + 2}`, 0.9, 0.62, {
        x: (span.from + span.to) / 2,
        y: 2.0,
        z: minZ + 0.07,
      });
    });
  }

  // Curtains at each window, and a shaft of light from it (medium and high).
  if (level >= 2) {
    for (const w of plan.windows) {
      for (const side of [-1, 1]) {
        const h = WINDOW_H + 0.5;
        const g = own(new PlaneGeometry(0.62, h, 5, 1));
        g.translate(0, -h / 2, 0);
        const pos = g.attributes.position;
        if (pos) {
          for (let i = 0; i < pos.count; i += 1) {
            pos.setZ(i, Math.sin(pos.getX(i) * 14) * 0.035);
          }
          g.computeVertexNormals();
        }
        const curtain = new Mesh(g, m.curtain);
        curtain.position.set(
          w.x + side * (w.width / 2 + 0.12),
          WINDOW_Y + WINDOW_H / 2 + 0.2,
          minZ + 0.2,
        );
        curtain.castShadow = true;
        loose.add(curtain);
        addSway(curtain, ambient.curtains, 0.012, w.x + side, 0);
      }
      bin.add(
        cyl(0.025, 0.025, w.width + 1.6, 8),
        p.metal,
        {
          x: w.x,
          y: WINDOW_Y + WINDOW_H / 2 + 0.22,
          z: minZ + 0.2,
          rz: Math.PI / 2,
        },
        { cast: false },
      );
      // The shaft: a quad from the window to the floor that fades out (the vertex colours darken the additive beam).
      const reach = 5.5;
      const top = WINDOW_Y + WINDOW_H / 2;
      const verts = [
        w.x - w.width / 2,
        top,
        minZ + 0.1,
        w.x + w.width / 2,
        top,
        minZ + 0.1,
        w.x + w.width / 2 + 0.6,
        0.02,
        minZ + reach,
        w.x - w.width / 2 + 0.6,
        0.02,
        minZ + reach,
      ];
      const g2 = own(new BufferGeometry());
      g2.setAttribute("position", new Float32BufferAttribute(verts, 3));
      g2.setAttribute(
        "color",
        new Float32BufferAttribute(
          [1, 1, 1, 1, 1, 1, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05],
          3,
        ),
      );
      g2.setIndex([0, 1, 2, 0, 2, 3]);
      const shaft = new Mesh(g2, m.beam);
      shaft.renderOrder = 2;
      loose.add(shaft);
    }
  }

  // ---- lights (high quality) ----------------------------------------------

  if (level >= 3) {
    const rest = layout.service.rest;
    const lamp = (
      x: number,
      y: number,
      z: number,
      day: number,
      night: number,
      color: number,
    ) => {
      const light = new PointLight(color, day, 9, 2);
      light.position.set(x, y, z);
      loose.add(light);
      lights.push({ light, day, night });
    };
    lamp(minX + width * 0.2, 2.4, rest.furnitureZ + 1.4, 3, 9, 0xffd9a0);
    lamp(maxX - width * 0.17, 2.4, rest.furnitureZ + 1.4, 3, 9, 0xffe6bf);
    lamp(manager.x, 2.6, manager.z + 1.0, 2.5, 8, 0xffd9a0);
    lamp(tools.x, 2.6, tools.z + 1.0, 2.5, 7, 0xbfe6ff);
  }

  // ---- screens (one dynamic material per desk) ----------------------------

  const group = bin.build();
  group.add(loose);

  const desks: DeskRig[] = [];
  const s = 1.2;
  const faceGeo = own(
    new PlaneGeometry(MONITOR.panelW * s, MONITOR.panelH * s),
  );
  const barGeo = own(new PlaneGeometry(0.5, 0.07));
  for (const st of layout.stations) {
    const make = (map: ReturnType<OfficeMaterials["screenMap"]>) =>
      new MeshStandardMaterial({
        color: 0x0d111c,
        emissive: 0x000000,
        emissiveIntensity: 1.6,
        roughness: 0.3,
        emissiveMap: map,
      });
    const screen = make(m.screenMap(st.index));
    const bar = make(null);
    const mz = st.z + 0.2;
    const face = new Mesh(faceGeo, screen);
    face.position.set(
      st.x,
      MODEL_SIZE.desk[1] + MONITOR.panelY * s,
      mz - MONITOR.front * s - 0.004,
    );
    face.rotation.y = Math.PI;
    const strip = new Mesh(barGeo, bar);
    strip.position.set(
      st.x,
      MODEL_SIZE.desk[1] + MONITOR.barY * s,
      mz + MONITOR.back * s + 0.004,
    );
    group.add(face, strip);
    desks.push({ screen, bar });
  }
  for (const t of m.screenMapsInUse()) ambient.screens.push(t);

  return {
    group,
    desks,
    ambient,
    setTheme: (theme) => {
      for (const l of lights)
        l.light.intensity = theme === "dark" ? l.night : l.day;
    },
    dispose: () => {
      group.traverse((o) => {
        if (o instanceof Mesh) o.geometry.dispose();
      });
      for (const g of owned) g.dispose();
      for (const d of desks) {
        d.screen.dispose();
        d.bar.dispose();
      }
    },
  };
}
