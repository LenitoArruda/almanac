import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from "three";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildLayout } from "../layout";
import { KIT_MODELS, type PropLevel } from "../scene-plan";
import { loadKit, type GltfLoadFn } from "./kit";
import { buildFurniture } from "./furniture";
import { Palette } from "./materials";
import { OfficeMaterials } from "./office-materials";
import { buildStationFurniture } from "./station-furniture";

// jsdom has no 2D canvas: the textures are skipped, as on a browser without one.
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
});

function fakeKitLoader(): GltfLoadFn {
  return async () => {
    const geometry = new BoxGeometry(0.4, 0.4, 0.4);
    const material = new MeshBasicMaterial();
    material.name = "wood";
    const scene = new Group();
    scene.add(new Mesh(geometry, material));
    return { scene };
  };
}

function meshes(group: Group): Mesh[] {
  const out: Mesh[] = [];
  group.traverse((o) => {
    if (o instanceof Mesh) out.push(o);
  });
  return out;
}

describe("furniture without the kit (CA6)", () => {
  it.each([1, 2, 3] as PropLevel[])(
    "builds the whole office from procedural pieces at level %i",
    (level) => {
      const layout = buildLayout(10);
      const palette = new Palette();
      const materials = new OfficeMaterials();
      const furniture = buildFurniture(layout, palette, materials, {
        kit: null,
        level,
      });
      expect(furniture.desks).toHaveLength(layout.capacity);
      expect(meshes(furniture.group).length).toBeGreaterThan(20);
      // Merged static pieces keep the draw calls few even for a full office.
      expect(meshes(furniture.group).length).toBeLessThan(220);
      furniture.dispose();
      materials.dispose();
      palette.dispose();
    },
  );

  it("does not throw on a kit that failed to load at all", async () => {
    const kit = await loadKit(KIT_MODELS, {
      baseUrl: "/",
      load: () => Promise.reject(new Error("offline")),
    });
    const layout = buildLayout(4);
    const palette = new Palette();
    const materials = new OfficeMaterials();
    const furniture = buildFurniture(layout, palette, materials, {
      kit: kit.size > 0 ? kit : null,
      level: 3,
    });
    expect(furniture.group.children.length).toBeGreaterThan(0);
    furniture.dispose();
  });

  it("uses a model of the kit where it is available", async () => {
    const kit = await loadKit(KIT_MODELS, {
      baseUrl: "/",
      load: fakeKitLoader(),
    });
    expect(kit.size).toBe(KIT_MODELS.length);
    const layout = buildLayout(4);
    const palette = new Palette();
    const materials = new OfficeMaterials();
    const withKit = buildFurniture(layout, palette, materials, {
      kit,
      level: 2,
    });
    const without = buildFurniture(layout, palette, materials, {
      kit: null,
      level: 2,
    });
    expect(meshes(withKit.group).length).toBeGreaterThan(0);
    expect(meshes(withKit.group).length).not.toBe(meshes(without.group).length);
    withKit.dispose();
    without.dispose();
  });

  it("gives every desk its own screen material (the state colour of its agent)", () => {
    const layout = buildLayout(9);
    const palette = new Palette();
    const materials = new OfficeMaterials();
    const furniture = buildFurniture(layout, palette, materials, {
      kit: null,
      level: 2,
    });
    expect(new Set(furniture.desks.map((d) => d.screen)).size).toBe(
      layout.capacity,
    );
    furniture.dispose();
  });

  it("adds the plants and curtains to the ambient targets only from level 2", () => {
    const layout = buildLayout(4);
    const palette = new Palette();
    const materials = new OfficeMaterials();
    const low = buildFurniture(layout, palette, materials, {
      kit: null,
      level: 1,
    });
    const mid = buildFurniture(layout, palette, materials, {
      kit: null,
      level: 2,
    });
    expect(low.ambient.curtains).toHaveLength(0);
    expect(mid.ambient.curtains.length).toBeGreaterThan(0);
    expect(mid.ambient.plants.length).toBeGreaterThan(0);
    low.dispose();
    mid.dispose();
  });

  it("builds and disposes the station furniture", () => {
    const layout = buildLayout(4);
    const palette = new Palette();
    const materials = new OfficeMaterials();
    const ambient = { plants: [], curtains: [], screens: [] };
    const stations = buildStationFurniture(
      layout.service,
      palette,
      materials,
      ambient,
    );
    expect(stations.group.children.length).toBeGreaterThan(5);
    expect(() => stations.dispose()).not.toThrow();
  });
});
