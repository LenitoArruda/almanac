import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it, vi } from "vitest";
import { KIT_SCALE, loadKit, type GltfLoadFn } from "./kit";

/** A fake glTF: one unit-ish box named like a Kenney material, with its origin in a corner. */
function fakeScene(materialName: string) {
  const geometry = new BoxGeometry(0.4, 0.38, 0.5);
  geometry.translate(0.2, 0.19, -0.25);
  const material = new MeshBasicMaterial();
  material.name = materialName;
  const scene = new Group();
  scene.add(new Mesh(geometry, material));
  return { scene };
}

describe("loadKit (CA6)", () => {
  it("recentres each model on the floor and scales it to metres", async () => {
    const load: GltfLoadFn = async () => fakeScene("wood");
    const kit = await loadKit(["desk"], { baseUrl: "/x/", load });
    const desk = kit.get("desk");
    expect(desk?.parts[0]?.material).toBe("wood");
    expect(desk?.size.x).toBeCloseTo(0.4 * KIT_SCALE, 5);
    expect(desk?.size.y).toBeCloseTo(0.38 * KIT_SCALE, 5);
    const box = desk?.parts[0]?.geometry.boundingBox;
    expect(box?.min.y).toBeCloseTo(0, 5);
    expect((box?.min.x ?? 0) + (box?.max.x ?? 0)).toBeCloseTo(0, 5);
    expect((box?.min.z ?? 0) + (box?.max.z ?? 0)).toBeCloseTo(0, 5);
  });

  it("asks for each file under the base url", async () => {
    const load = vi.fn<GltfLoadFn>(async () => fakeScene("metal"));
    await loadKit(["desk", "chairDesk"], {
      baseUrl: "/office/furniture/",
      load,
    });
    expect(load.mock.calls.map(([url]) => url)).toEqual([
      "/office/furniture/desk.glb",
      "/office/furniture/chairDesk.glb",
    ]);
  });

  it("never rejects: a model that fails is simply missing", async () => {
    const load: GltfLoadFn = async (url) => {
      if (url.endsWith("chairDesk.glb")) throw new Error("404");
      return fakeScene("wood");
    };
    const kit = await loadKit(["desk", "chairDesk"], { baseUrl: "/", load });
    expect(kit.size).toBe(1);
    expect(kit.get("desk")).toBeDefined();
    expect(kit.get("chairDesk")).toBeUndefined();
  });

  it("gives an empty library when every file is unavailable (slow or offline network)", async () => {
    const load: GltfLoadFn = () => Promise.reject(new Error("offline"));
    const kit = await loadKit(["desk", "chairDesk"], { baseUrl: "/", load });
    expect(kit.size).toBe(0);
    expect(() => kit.dispose()).not.toThrow();
  });

  it("ignores a file with no mesh", async () => {
    const kit = await loadKit(["desk"], {
      baseUrl: "/",
      load: async () => ({ scene: new Group() }),
    });
    expect(kit.size).toBe(0);
  });

  it("frees the geometry on dispose", async () => {
    const load: GltfLoadFn = async () => fakeScene("wood");
    const kit = await loadKit(["desk"], { baseUrl: "/", load });
    const geometry = kit.get("desk")?.parts[0]?.geometry;
    const dispose = vi.fn();
    geometry?.addEventListener("dispose", dispose);
    kit.dispose();
    expect(dispose).toHaveBeenCalled();
    expect(kit.size).toBe(0);
  });
});
