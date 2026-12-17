import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  type BufferGeometry,
  type Material,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import type { ServiceStation, ServiceStations } from "../stations";
import type { Palette } from "./materials";

/**
 * The furniture of the two shared stations (spec 028): a workbench with
 * terminals and server racks (tools) and the manager's desk with its chair
 * (approval). It is a few dozen simple meshes next to the merged desks, with the
 * footprints that `stations.ts` hands to the routing, so robots walk around them.
 */
export type StationFurniture = { group: Group; dispose: () => void };

export function buildStationFurniture(
  service: ServiceStations,
  p: Palette,
): StationFurniture {
  const group = new Group();
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const geo = <T extends BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const screenGreen = new MeshStandardMaterial({
    color: 0x0d111c,
    emissive: 0x3ed07a,
    emissiveIntensity: 1.6,
    roughness: 0.3,
  });
  const screenAmber = new MeshStandardMaterial({
    color: 0x0d111c,
    emissive: 0xf2b134,
    emissiveIntensity: 1.6,
    roughness: 0.3,
  });
  materials.push(screenGreen, screenAmber);

  const put = (
    g: BufferGeometry,
    m: Material,
    x: number,
    y: number,
    z: number,
    shadow = true,
    ry = 0,
  ) => {
    const mesh = new Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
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

  const table = (s: ServiceStation, top: Material) => {
    put(rbox(s.width, 0.09, s.depth), top, s.x, 0.82, s.z);
    for (const side of [-1, 1]) {
      put(
        box(0.07, 0.78, s.depth - 0.1),
        p.metal,
        s.x + side * (s.width / 2 - 0.12),
        0.39,
        s.z,
      );
    }
    put(
      box(s.width - 0.3, 0.45, 0.04),
      p.woodDark,
      s.x,
      0.55,
      s.z - s.depth / 2 + 0.1,
    );
  };

  // Tools station: a workbench with terminals, a toolbox and two racks at its ends.
  const tools = service.tools;
  table(tools, p.wood);
  for (const dx of [-0.8, 0.8]) {
    put(
      rbox(0.8, 0.5, 0.05, 0.02),
      p.plastic,
      tools.x + dx,
      1.3,
      tools.z - 0.2,
    );
    put(
      geo(new BoxGeometry(0.7, 0.4, 0.02)),
      screenGreen,
      tools.x + dx,
      1.3,
      tools.z - 0.165,
      false,
    );
    put(cyl(0.03, 0.03, 0.22), p.plastic, tools.x + dx, 1.0, tools.z - 0.2);
  }
  put(rbox(0.5, 0.2, 0.3, 0.03), p.pot, tools.x, 0.97, tools.z + 0.2);
  put(rbox(0.5, 0.05, 0.12, 0.02), p.metal, tools.x, 1.1, tools.z + 0.2);
  for (const side of [-1, 1]) {
    const rx = tools.x + side * (tools.width / 2 + 0.5);
    put(rbox(0.8, 1.9, 0.7, 0.05), p.plastic, rx, 0.95, tools.z);
    for (let i = 0; i < 5; i += 1) {
      put(
        geo(new BoxGeometry(0.62, 0.05, 0.02)),
        i % 2 === 0 ? screenGreen : screenAmber,
        rx,
        0.35 + i * 0.32,
        tools.z + 0.355,
        false,
      );
    }
  }

  // Manager desk: a big desk, two monitors, an approvals tray and the empty chair behind it.
  const manager = service.manager;
  table(manager, p.woodDark);
  for (const dx of [-0.6, 0.6]) {
    put(
      rbox(0.8, 0.5, 0.05, 0.02),
      p.plastic,
      manager.x + dx,
      1.3,
      manager.z - 0.15,
    );
    put(
      geo(new BoxGeometry(0.7, 0.4, 0.02)),
      screenAmber,
      manager.x + dx,
      1.3,
      manager.z - 0.115,
      false,
    );
    put(
      cyl(0.03, 0.03, 0.22),
      p.plastic,
      manager.x + dx,
      1.0,
      manager.z - 0.15,
    );
  }
  put(box(0.5, 0.04, 0.36), p.metal, manager.x + 0.1, 0.89, manager.z + 0.25);
  put(box(0.42, 0.05, 0.3), p.paper, manager.x + 0.1, 0.93, manager.z + 0.25);
  const chairZ = manager.z - manager.depth / 2 - 0.55;
  put(cyl(0.34, 0.34, 0.04, 5), p.plastic, manager.x, 0.1, chairZ);
  put(cyl(0.04, 0.04, 0.36), p.metal, manager.x, 0.28, chairZ);
  put(rbox(0.78, 0.14, 0.74, 0.05), p.fabricAlt, manager.x, 0.5, chairZ);
  put(rbox(0.74, 0.95, 0.1, 0.05), p.fabricAlt, manager.x, 1.0, chairZ - 0.4);

  return {
    group,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}
