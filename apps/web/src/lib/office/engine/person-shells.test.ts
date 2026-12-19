import { BufferAttribute, BufferGeometry, Float32BufferAttribute } from "three";
import { describe, expect, it } from "vitest";
import { buildShell, GARMENTS, mergeShells } from "./person-shells";

/**
 * A tiny "body": one quad per bone, stacked from the feet up, all facing +z.
 * Joint index i points at `bones[i]`, with full weight.
 */
const bones = [
  "foot_l",
  "calf_l",
  "thigh_l",
  "pelvis",
  "spine_01",
  "spine_03",
  "upperarm_l",
  "Head",
];

function body(): BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const index: number[] = [];
  bones.forEach((_, b) => {
    const y = b * 0.2;
    // Two columns of vertices, left of the middle and right of it.
    for (const [x, yy] of [
      [-0.03, y],
      [0.03, y],
      [-0.03, y + 0.2],
      [0.03, y + 0.2],
    ] as const) {
      positions.push(x, yy, 0);
      normals.push(0, 0, 1);
      skinIndex.push(b, 0, 0, 0);
      skinWeight.push(1, 0, 0, 0);
    }
    const o = b * 4;
    index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
  });
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(positions, 3));
  g.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  g.setAttribute(
    "uv",
    new Float32BufferAttribute(
      new Array((positions.length / 3) * 2).fill(0),
      2,
    ),
  );
  g.setAttribute(
    "skinIndex",
    new BufferAttribute(new Uint16Array(skinIndex), 4),
  );
  g.setAttribute("skinWeight", new Float32BufferAttribute(skinWeight, 4));
  g.setIndex(index);
  return g;
}

const bonesOf = (shell: BufferGeometry) => {
  const idx = shell.getAttribute("skinIndex");
  return new Set(
    Array.from({ length: idx.count }, (_, i) => bones[idx.getX(i)]),
  );
};

describe("garment shells", () => {
  it("cover only the bones of the garment (a shirt is not trousers)", () => {
    const top = buildShell(body(), bones, "top-short");
    expect([...bonesOf(top)].sort()).toEqual(
      ["pelvis", "spine_01", "spine_03", "upperarm_l"].sort(),
    );
    const pants = buildShell(body(), bones, "pants-long");
    expect([...bonesOf(pants)].sort()).toEqual(
      ["calf_l", "pelvis", "thigh_l"].sort(),
    );
    const shorts = buildShell(body(), bones, "pants-shorts");
    expect(bonesOf(shorts).has("calf_l")).toBe(false);
    const shoes = buildShell(body(), bones, "shoes");
    expect([...bonesOf(shoes)]).toEqual(["foot_l"]);
  });

  it("stand off the skin by the garment's thickness, along the normals", () => {
    const pants = buildShell(body(), bones, "pants-long");
    const z = pants.getAttribute("position");
    for (let i = 0; i < z.count; i++)
      expect(z.getZ(i)).toBeCloseTo(GARMENTS["pants-long"].inflate, 6);
  });

  it("keep the skinning of the body, so they move with it", () => {
    const top = buildShell(body(), bones, "top-long");
    expect(top.getAttribute("skinWeight").count).toBe(
      top.getAttribute("position").count,
    );
    expect(top.getIndex()?.count ?? 0).toBeGreaterThan(0);
  });

  it("leave a strip down the front of an open jacket", () => {
    const closed = buildShell(body(), bones, "jacket-closed");
    const open = buildShell(body(), bones, "jacket-open");
    expect(open.getIndex()?.count ?? 0).toBeLessThan(
      closed.getIndex()?.count ?? 0,
    );
  });

  it("merge into one geometry with a colour per garment", () => {
    const merged = mergeShells([
      { geometry: buildShell(body(), bones, "top-short"), color: 0xff0000 },
      { geometry: buildShell(body(), bones, "pants-long"), color: 0x0000ff },
    ]);
    expect(merged).not.toBeNull();
    const color = merged?.getAttribute("color");
    expect(color?.count).toBe(merged?.getAttribute("position").count);
    const reds = Array.from(
      { length: color?.count ?? 0 },
      (_, i) => color?.getX(i) ?? 0,
    );
    expect(Math.max(...reds)).toBeGreaterThan(0);
    expect(Math.min(...reds)).toBe(0);
  });
});
