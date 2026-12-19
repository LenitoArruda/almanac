import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  type BufferGeometry,
  type Material,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { MODEL_SIZE } from "../scene-plan";
import type { ServiceStations } from "../stations";
import type { AmbientTargets } from "./ambient";
import { MONITOR } from "./furniture";
import type { Palette } from "./materials";
import type { OfficeMaterials } from "./office-materials";

/**
 * What the two shared stations (spec 028) add to the pieces of the scene plan
 * (the workbench, the manager desk, their monitors and the chair come from
 * there, see `scene-plan.ts`): the screens that show content (green at the
 * tools, amber at the manager), the server racks with their colour strips and
 * the approvals tray. A few dozen simple meshes, inside the footprints that
 * `stations.ts` hands to the routing, so people walk around them.
 */
export type StationFurniture = { group: Group; dispose: () => void };

export function buildStationFurniture(
  service: ServiceStations,
  p: Palette,
  m: OfficeMaterials,
  ambient: AmbientTargets,
): StationFurniture {
  const group = new Group();
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const geo = <T extends BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const glow = (emissive: number, variant: number | null) => {
    const material = new MeshStandardMaterial({
      color: 0x0d111c,
      emissive,
      emissiveIntensity: 1.6,
      roughness: 0.3,
      emissiveMap: variant === null ? null : m.screenMap(variant),
    });
    materials.push(material);
    return material;
  };
  const screenGreen = glow(0x3ed07a, 1);
  const screenAmber = glow(0xf2b134, 2);
  const ledGreen = glow(0x3ed07a, null);
  const ledAmber = glow(0xf2b134, null);
  for (const t of m.screenMapsInUse()) {
    if (!ambient.screens.includes(t)) ambient.screens.push(t);
  }

  const put = (
    g: BufferGeometry,
    material: Material,
    x: number,
    y: number,
    z: number,
    shadow = true,
  ) => {
    const mesh = new Mesh(g, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  const box = (w: number, h: number, d: number) =>
    geo(new BoxGeometry(w, h, d));
  const rbox = (w: number, h: number, d: number, r = 0.04) =>
    geo(new RoundedBoxGeometry(w, h, d, 3, r));
  const cyl = (rt: number, rb: number, h: number, seg = 16) =>
    geo(new CylinderGeometry(rt, rb, h, seg));

  const top = MODEL_SIZE.desk[1];
  /** The content of a monitor of the plan, facing +z (towards the lane). */
  const face = (material: Material, x: number, z: number, scale: number) => {
    const plane = geo(
      new PlaneGeometry(MONITOR.panelW * scale, MONITOR.panelH * scale),
    );
    put(
      plane,
      material,
      x,
      top + MONITOR.panelY * scale,
      z + MONITOR.front * scale + 0.004,
      false,
    );
  };

  // Tools station: the content of its two terminals, a toolbox and two racks at its ends.
  const tools = service.tools;
  for (const dx of [-0.8, 0.8])
    face(screenGreen, tools.x + dx, tools.z - 0.2, 1.25);
  put(
    rbox(0.5, 0.2, 0.3, 0.03),
    p.pot,
    tools.x - 0.55,
    top + 0.1,
    tools.z + 0.1,
  );
  put(
    rbox(0.5, 0.05, 0.12, 0.02),
    p.metal,
    tools.x - 0.55,
    top + 0.23,
    tools.z + 0.1,
  );
  for (const side of [-1, 1]) {
    const rx = tools.x + side * (tools.width / 2 + 0.5);
    put(rbox(0.8, 1.9, 0.7, 0.05), p.plastic, rx, 0.95, tools.z);
    for (let i = 0; i < 5; i += 1) {
      put(
        geo(new BoxGeometry(0.62, 0.05, 0.02)),
        i % 2 === 0 ? ledGreen : ledAmber,
        rx,
        0.35 + i * 0.32,
        tools.z + 0.355,
        false,
      );
    }
  }

  // Manager desk: the content of its two monitors and an approvals tray.
  const manager = service.manager;
  for (const dx of [-0.6, 0.6])
    face(screenAmber, manager.x + dx, manager.z - 0.15, 1.25);
  put(
    box(0.5, 0.04, 0.36),
    p.metal,
    manager.x + 0.55,
    top + 0.04,
    manager.z + 0.25,
  );
  put(
    box(0.42, 0.05, 0.3),
    p.paper,
    manager.x + 0.55,
    top + 0.085,
    manager.z + 0.25,
  );
  put(
    cyl(0.05, 0.045, 0.1, 14),
    p.mug,
    manager.x - 0.5,
    top + 0.05,
    manager.z + 0.2,
  );

  return {
    group,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const mat of materials) mat.dispose();
    },
  };
}
