import { BufferAttribute, BufferGeometry, Color } from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * Clothes without clothed models (spec 030): the pack only has bodies in
 * underwear, so each garment is a shell cut out of the body mesh by bone region
 * (a vertex belongs to a garment when most of its skin weight sits on that
 * garment's bones), pushed out along the normals and skinned to the same
 * skeleton, so it moves with the body for free. Pure geometry work.
 */

export type Garment =
  | "top-short"
  | "top-long"
  | "pants-long"
  | "pants-shorts"
  | "shoes"
  | "jacket-open"
  | "jacket-closed";

type Spec = {
  /** Bones the garment covers. */
  bones: readonly string[];
  /** How far it stands off the skin (metres), so layers do not fight. */
  inflate: number;
  /** An open jacket leaves a strip down the front. */
  slit?: boolean;
};

const sides = (names: readonly string[]) =>
  names.flatMap((n) => [`${n}_l`, `${n}_r`]);

const TORSO = ["spine_01", "spine_02", "spine_03"];

export const GARMENTS: Record<Garment, Spec> = {
  "top-short": {
    bones: [...TORSO, "pelvis", ...sides(["clavicle", "upperarm"])],
    inflate: 0.007,
  },
  "top-long": {
    bones: [...TORSO, "pelvis", ...sides(["clavicle", "upperarm", "lowerarm"])],
    inflate: 0.007,
  },
  "pants-long": {
    bones: ["pelvis", ...sides(["thigh", "calf"])],
    inflate: 0.011,
  },
  "pants-shorts": {
    bones: ["pelvis", ...sides(["thigh"])],
    inflate: 0.011,
  },
  shoes: {
    bones: sides(["foot", "ball", "ball_leaf"]),
    inflate: 0.014,
  },
  "jacket-open": {
    bones: [...TORSO, ...sides(["clavicle", "upperarm", "lowerarm"])],
    inflate: 0.017,
    slit: true,
  },
  "jacket-closed": {
    bones: [...TORSO, ...sides(["clavicle", "upperarm", "lowerarm"])],
    inflate: 0.017,
  },
};

/** Share of a vertex's skin weight that must sit on the garment's bones. */
const MEMBERSHIP = 0.55;
/** Half-width of the strip an open jacket leaves bare (metres). */
const SLIT_HALF = 0.045;

/**
 * The shell of one garment cut from `source` (a skinned body geometry in bind
 * pose). `boneNames[i]` is the bone that joint index `i` points at.
 */
export function buildShell(
  source: BufferGeometry,
  boneNames: readonly string[],
  garment: Garment,
): BufferGeometry {
  const spec = GARMENTS[garment];
  const covered = new Set(spec.bones);
  const position = source.getAttribute("position");
  const normal = source.getAttribute("normal");
  const uv = source.getAttribute("uv");
  const skinIndex = source.getAttribute("skinIndex");
  const skinWeight = source.getAttribute("skinWeight");
  const index = source.getIndex();
  if (!position || !normal || !skinIndex || !skinWeight || !index) {
    throw new Error("The body geometry is not a skinned, indexed mesh");
  }

  const count = position.count;
  const inside = new Uint8Array(count);
  for (let v = 0; v < count; v++) {
    let share = 0;
    for (let k = 0; k < 4; k++) {
      const name = boneNames[skinIndex.getComponent(v, k)];
      if (name !== undefined && covered.has(name))
        share += skinWeight.getComponent(v, k);
    }
    inside[v] = share >= MEMBERSHIP ? 1 : 0;
  }

  const remap = new Int32Array(count).fill(-1);
  const kept: number[] = [];
  const tris: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    const b = index.getX(i + 1);
    const c = index.getX(i + 2);
    if (!inside[a] || !inside[b] || !inside[c]) continue;
    if (spec.slit) {
      const cx = (position.getX(a) + position.getX(b) + position.getX(c)) / 3;
      const nz = (normal.getZ(a) + normal.getZ(b) + normal.getZ(c)) / 3;
      if (Math.abs(cx) < SLIT_HALF && nz > 0.15) continue;
    }
    for (const v of [a, b, c]) {
      if (remap[v] === -1) {
        remap[v] = kept.length;
        kept.push(v);
      }
      tris.push(remap[v] as number);
    }
  }

  const geometry = new BufferGeometry();
  const n = kept.length;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const uvs = new Float32Array(n * 2);
  const idx = new Uint16Array(n * 4);
  const wgt = new Float32Array(n * 4);
  kept.forEach((v, o) => {
    for (let k = 0; k < 3; k++) {
      const nk = normal.getComponent(v, k);
      nor[o * 3 + k] = nk;
      pos[o * 3 + k] = position.getComponent(v, k) + nk * spec.inflate;
    }
    if (uv) {
      uvs[o * 2] = uv.getX(v);
      uvs[o * 2 + 1] = uv.getY(v);
    }
    for (let k = 0; k < 4; k++) {
      idx[o * 4 + k] = skinIndex.getComponent(v, k);
      wgt[o * 4 + k] = skinWeight.getComponent(v, k);
    }
  });
  geometry.setAttribute("position", new BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new BufferAttribute(nor, 3));
  geometry.setAttribute("uv", new BufferAttribute(uvs, 2));
  geometry.setAttribute("skinIndex", new BufferAttribute(idx, 4));
  geometry.setAttribute("skinWeight", new BufferAttribute(wgt, 4));
  geometry.setIndex(
    n > 65535
      ? new BufferAttribute(new Uint32Array(tris), 1)
      : new BufferAttribute(new Uint16Array(tris), 1),
  );
  return geometry;
}

/**
 * Garments merged into one geometry with a colour per garment, so a person's
 * clothes cost one draw call. The result belongs to the caller.
 */
export function mergeShells(
  parts: readonly { geometry: BufferGeometry; color: number }[],
): BufferGeometry | null {
  const painted = parts.map(({ geometry, color }) => {
    const copy = geometry.clone();
    const rgb = new Color(color);
    const count = copy.getAttribute("position").count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      colors[i * 3] = rgb.r;
      colors[i * 3 + 1] = rgb.g;
      colors[i * 3 + 2] = rgb.b;
    }
    copy.setAttribute("color", new BufferAttribute(colors, 3));
    return copy;
  });
  const merged = mergeGeometries(painted, false);
  for (const g of painted) g.dispose();
  return merged;
}
