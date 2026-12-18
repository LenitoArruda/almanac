import {
  Box3,
  Mesh,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

/**
 * The furniture models (spec 031): a subset of the Kenney Furniture Kit (CC0,
 * see `public/CREDITS.md`), loaded on demand with the office chunk. The loader
 * only hands out geometry: the kit files use `KHR_materials_unlit`, so their own
 * materials are thrown away and every part keeps just the Kenney material name
 * (`wood`, `metal`, `carpet`...), which `OfficeMaterials` maps to a shared lit
 * material. Models are recentred (x and z on the middle of the box, the bottom
 * on the floor) and scaled to metres, so the plan can place them by centre.
 */

/** Kenney models are about half real size: this puts a desk top at 0.76 m. */
export const KIT_SCALE = 2;

export type KitPart = {
  geometry: BufferGeometry;
  /** Name of the Kenney material of this part. */
  material: string;
};

export type KitModel = {
  name: string;
  parts: KitPart[];
  /** Size in metres after scaling. */
  size: Vector3;
};

export type KitLibrary = {
  get: (name: string) => KitModel | undefined;
  readonly size: number;
  dispose: () => void;
};

/** What `GLTFLoader.loadAsync` resolves to, reduced to what the kit reads (injectable for tests). */
export type GltfLike = { scene: Object3D };
export type GltfLoadFn = (url: string) => Promise<GltfLike>;

const defaultLoad: GltfLoadFn = (url) => new GLTFLoader().loadAsync(url);

function toModel(name: string, scene: Object3D): KitModel | null {
  scene.updateMatrixWorld(true);
  const parts: KitPart[] = [];
  scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(mesh.matrixWorld);
    const material = (mesh.material as Material).name || "_defaultMat";
    parts.push({ geometry, material });
  });
  if (parts.length === 0) return null;
  const box = new Box3();
  for (const part of parts) {
    part.geometry.computeBoundingBox();
    if (part.geometry.boundingBox) box.union(part.geometry.boundingBox);
  }
  const center = box.getCenter(new Vector3());
  for (const part of parts) {
    part.geometry.translate(-center.x, -box.min.y, -center.z);
    part.geometry.scale(KIT_SCALE, KIT_SCALE, KIT_SCALE);
    part.geometry.computeBoundingBox();
  }
  const size = box.getSize(new Vector3()).multiplyScalar(KIT_SCALE);
  return { name, parts, size };
}

/**
 * Loads the named models. A model that fails (network, missing file, bad data)
 * is simply absent from the library and the scene keeps the procedural piece in
 * its place (CA6); this never rejects.
 */
export async function loadKit(
  names: readonly string[],
  options: {
    baseUrl: string;
    load?: GltfLoadFn;
    signal?: { aborted: boolean };
  },
): Promise<KitLibrary> {
  const load = options.load ?? defaultLoad;
  const models = new Map<string, KitModel>();
  const results = await Promise.allSettled(
    names.map(async (name) => {
      const gltf = await load(`${options.baseUrl}${name}.glb`);
      return toModel(name, gltf.scene);
    }),
  );
  results.forEach((result, i) => {
    const name = names[i];
    if (name && result.status === "fulfilled" && result.value)
      models.set(name, result.value);
  });
  return {
    get: (name) => models.get(name),
    get size() {
      return models.size;
    },
    dispose: () => {
      for (const model of models.values())
        for (const part of model.parts) part.geometry.dispose();
      models.clear();
    },
  };
}

/** Where the engine finds the files, honouring the app's base path. */
export function kitBaseUrl(): string {
  const base = (import.meta.env.BASE_URL as string | undefined) ?? "/";
  return `${base.endsWith("/") ? base : `${base}/`}office/furniture/`;
}
