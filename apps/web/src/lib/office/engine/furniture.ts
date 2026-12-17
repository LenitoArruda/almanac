import {
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Material,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { SEAT_OFFSET, type OfficeLayout } from "../layout";
import type { Palette } from "./materials";

/**
 * The static office: floor, walls, windows, desks, chairs and decoration.
 * Everything that never changes while the page is open is merged into one mesh
 * per material, so 30 desks cost a handful of draw calls (CA11). Only the desk
 * screens are separate, because their colour follows the robot's state.
 */

type Placement = {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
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
      new Vector3(1, 1, 1),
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
  new RoundedBoxGeometry(w, h, d, 3, r);
const cyl = (rt: number, rb: number, h: number, seg = 16) =>
  new CylinderGeometry(rt, rb, h, seg);

/** Where a robot sits relative to its desk centre. */
export const SEAT_OFFSET_Z = SEAT_OFFSET;

export type DeskRig = {
  /** Shared by the monitor screen and the lamp on its back; follows the robot's state. */
  screen: MeshStandardMaterial;
};

export type Furniture = {
  group: Group;
  desks: DeskRig[];
  dispose: () => void;
};

function addDesk(
  bin: MergeBin,
  p: Palette,
  x: number,
  z: number,
  index: number,
): void {
  const at = (
    dx: number,
    y: number,
    dz: number,
    extra: Placement = {},
  ): Placement => ({
    x: x + dx,
    y,
    z: z + dz,
    ...extra,
  });
  // Rug
  bin.add(rbox(3.9, 0.03, 4.4, 0.012), p.rug, at(0, 0.015, -0.55), {
    cast: false,
  });
  // Desk top, legs and modesty panel
  bin.add(rbox(2.5, 0.09, 1.2), p.wood, at(0, 0.76, 0));
  for (const side of [-1, 1]) {
    bin.add(box(0.07, 0.72, 1.05), p.metal, at(side * 1.12, 0.36, 0));
  }
  bin.add(box(2.1, 0.4, 0.04), p.woodDark, at(0, 0.5, -0.5));
  // Monitor
  bin.add(cyl(0.2, 0.24, 0.025), p.plastic, at(0, 0.82, -0.4));
  bin.add(cyl(0.035, 0.035, 0.24), p.plastic, at(0, 0.94, -0.4));
  bin.add(rbox(1.0, 0.6, 0.06, 0.025), p.plastic, at(0, 1.2, -0.42));
  // Keyboard, mouse, papers
  bin.add(rbox(0.82, 0.03, 0.27, 0.01), p.plastic, at(-0.1, 0.825, 0.05));
  bin.add(rbox(0.1, 0.035, 0.16, 0.015), p.plastic, at(0.62, 0.827, 0.07));
  bin.add(box(0.36, 0.012, 0.5), p.paper, at(-0.95, 0.812, 0.08, { ry: 0.2 }));
  // Mug
  bin.add(cyl(0.07, 0.06, 0.13, 14), p.mug, at(0.95, 0.865, -0.12));
  // Desk accessory: a plant on even desks, a lamp on odd ones
  if (index % 2 === 0) {
    bin.add(cyl(0.1, 0.08, 0.14, 12), p.pot, at(1.02, 0.875, 0.2));
    bin.add(new SphereGeometry(0.15, 12, 8), p.leaf, at(1.02, 1.04, 0.2));
  } else {
    bin.add(cyl(0.09, 0.11, 0.03, 12), p.plastic, at(1.0, 0.83, 0.2));
    bin.add(cyl(0.012, 0.012, 0.42, 6), p.metal, at(1.0, 1.03, 0.2));
    bin.add(new SphereGeometry(0.09, 10, 8), p.lamp, at(1.0, 1.27, 0.14), {
      cast: false,
    });
  }
  // Chair: swivel base, seat and backrest (the robot sits here)
  const cz = SEAT_OFFSET_Z;
  bin.add(cyl(0.34, 0.34, 0.04, 5), p.plastic, at(0, 0.1, cz));
  bin.add(cyl(0.04, 0.04, 0.36), p.metal, at(0, 0.28, cz));
  const fabric = index % 3 === 1 ? p.fabricAlt : p.fabric;
  bin.add(rbox(0.74, 0.12, 0.7, 0.05), fabric, at(0, 0.5, cz));
  bin.add(
    rbox(0.7, 0.84, 0.1, 0.05),
    fabric,
    at(0, 0.98, cz - 0.38, { rx: -0.08 }),
  );
}

export function buildFurniture(layout: OfficeLayout, p: Palette): Furniture {
  const bin = new MergeBin();
  const { minX, maxX, minZ, maxZ } = layout.bounds;
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;

  // Floor slab, boards and the low front curb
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

  // Back wall with windows, side walls with glass
  const wallH = 3.6;
  bin.add(box(width + 0.8, wallH, 0.3), p.wall, {
    x: cx,
    y: wallH / 2,
    z: minZ - 0.15,
  });
  bin.add(box(width + 0.8, 0.16, 0.36), p.wallTrim, {
    x: cx,
    y: 0.08,
    z: minZ - 0.15,
  });
  const windows = Math.max(2, Math.floor(width / 5.2));
  for (let i = 0; i < windows; i += 1) {
    const wx = minX + ((i + 0.5) * width) / windows;
    bin.add(
      box(2.9, 1.9, 0.08),
      p.wallTrim,
      { x: wx, y: 2.3, z: minZ + 0.01 },
      { cast: false },
    );
    const pane = new PlaneGeometry(2.7, 1.7);
    bin.add(
      pane,
      p.sky,
      { x: wx, y: 2.3, z: minZ + 0.06 },
      { cast: false, receive: false },
    );
    bin.add(
      box(0.06, 1.7, 0.04),
      p.wallTrim,
      { x: wx, y: 2.3, z: minZ + 0.07 },
      { cast: false },
    );
    bin.add(
      box(2.7, 0.06, 0.04),
      p.wallTrim,
      { x: wx, y: 2.3, z: minZ + 0.07 },
      { cast: false },
    );
  }
  for (const side of [-1, 1]) {
    const sx = side < 0 ? minX - 0.1 : maxX + 0.1;
    bin.add(box(0.2, 0.9, depth + 0.4), p.wall, { x: sx, y: 0.45, z: cz });
    bin.add(
      box(0.06, 1.5, depth + 0.4),
      p.glass,
      { x: sx, y: 1.65, z: cz },
      { cast: false, receive: false },
    );
  }

  // Desks
  layout.stations.forEach((s) => addDesk(bin, p, s.x, s.z, s.index));

  // Shelves along the back wall, with books
  const bookMats = [p.fabricAlt, p.fabric, p.leaf, p.rug, p.wood, p.paper];
  const shelves = Math.max(1, Math.floor(width / 12));
  for (let i = 0; i < shelves; i += 1) {
    const sx = minX + ((i + 0.5) * width) / shelves;
    const sz = minZ + 0.35;
    bin.add(box(2.4, 1.3, 0.5), p.woodDark, { x: sx, y: 0.65, z: sz });
    for (let row = 0; row < 2; row += 1) {
      for (let b = 0; b < 7; b += 1) {
        const mat = bookMats[(row * 7 + b + i) % bookMats.length] ?? p.paper;
        bin.add(box(0.2, 0.34 + ((b * 5) % 3) * 0.05, 0.3), mat, {
          x: sx - 0.95 + b * 0.31,
          y: 0.3 + row * 0.6,
          z: sz + 0.12,
        });
      }
    }
  }

  // Plants in the corners, a floor lamp and a water cooler
  const plant = (px: number, pz: number, scale = 1) => {
    bin.add(cyl(0.3 * scale, 0.22 * scale, 0.5 * scale, 14), p.pot, {
      x: px,
      y: 0.25 * scale,
      z: pz,
    });
    bin.add(new SphereGeometry(0.55 * scale, 14, 10), p.leaf, {
      x: px,
      y: 0.95 * scale,
      z: pz,
    });
    bin.add(new SphereGeometry(0.38 * scale, 12, 8), p.leafLight, {
      x: px + 0.2 * scale,
      y: 1.35 * scale,
      z: pz - 0.1 * scale,
    });
  };
  plant(minX + 0.9, minZ + 1.0, 1.3);
  plant(maxX - 0.9, minZ + 1.0, 1.1);
  plant(minX + 0.9, maxZ - 0.8);
  plant(maxX - 0.9, maxZ - 0.8, 1.2);
  for (const side of [-1, 1]) {
    const lx = side < 0 ? minX + 0.7 : maxX - 0.7;
    bin.add(cyl(0.22, 0.26, 0.05, 14), p.plastic, { x: lx, y: 0.03, z: cz });
    bin.add(cyl(0.025, 0.025, 1.8, 8), p.metal, { x: lx, y: 0.95, z: cz });
    bin.add(
      cyl(0.2, 0.3, 0.34, 14),
      p.lamp,
      { x: lx, y: 1.95, z: cz },
      { cast: false },
    );
  }
  bin.add(rbox(0.6, 1.1, 0.6, 0.05), p.ceramic, {
    x: maxX - 2.2,
    y: 0.55,
    z: minZ + 0.7,
  });
  bin.add(
    cyl(0.2, 0.2, 0.5, 14),
    p.water,
    { x: maxX - 2.2, y: 1.35, z: minZ + 0.7 },
    { cast: false },
  );

  const group = bin.build();

  // The screens: one dynamic material per desk, on the monitor face and on its back.
  const desks: DeskRig[] = [];
  const screenGeo = new PlaneGeometry(0.9, 0.5);
  const barGeo = new PlaneGeometry(0.5, 0.07);
  for (const s of layout.stations) {
    const screen = new MeshStandardMaterial({
      color: 0x0d111c,
      emissive: 0x000000,
      emissiveIntensity: 1.6,
      roughness: 0.3,
    });
    const face = new Mesh(screenGeo, screen);
    face.position.set(s.x, 1.2, s.z - 0.42 - 0.033);
    face.rotation.y = Math.PI;
    const bar = new Mesh(barGeo, screen);
    bar.position.set(s.x, 1.46, s.z - 0.42 + 0.033);
    group.add(face, bar);
    desks.push({ screen });
  }

  return {
    group,
    desks,
    dispose: () => {
      group.traverse((o) => {
        if (o instanceof Mesh) o.geometry.dispose();
      });
      for (const d of desks) d.screen.dispose();
      screenGeo.dispose();
      barGeo.dispose();
    },
  };
}
