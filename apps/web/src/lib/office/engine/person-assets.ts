import {
  Box3,
  Matrix4,
  SRGBColorSpace,
  TextureLoader,
  type AnimationClip,
  type BufferGeometry,
  type Group,
  type SkinnedMesh,
  type Texture,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import type { Gender, HairId } from "../people";

/**
 * The files of the people pack (spec 030, all CC0 by Quaternius, see
 * `public/CREDITS.md`), loaded on demand and only by the office chunk. Bodies and
 * clips are required; hair and skin maps are best effort. If the required files do
 * not come, the state is `failed` and the scene keeps its simple stand-ins (CA6).
 */

export type AssetState = "idle" | "loading" | "ready" | "failed";

export type LoadedBody = {
  scene: Group;
  body: SkinnedMesh;
  eyes: SkinnedMesh | null;
  brows: SkinnedMesh | null;
  /** Bone names in joint order, to read the skin weights. */
  boneNames: string[];
  /** Standing height of the bind pose, in metres. */
  height: number;
  /** Where the eyes are in the bind pose (for glasses). */
  eyeBox: Box3;
};

export type LoadedHair = {
  geometry: BufferGeometry;
  boneNames: string[];
  boneInverses: Matrix4[];
  bindMatrix: Matrix4;
};

export type SkinMap = "light" | "dark";

export const CLIP_FILE = "animations/people-clips.glb";

const HAIR_IDS: readonly (HairId | "Hair_Beard")[] = [
  "Hair_Long",
  "Hair_Buns",
  "Hair_SimpleParted",
  "Hair_BuzzedFemale",
  "Hair_Buzzed",
  "Hair_Beard",
];

/** Where the pack lives under `public/` (the app is served from the root). */
const PEOPLE_URL = "/office/people/";

function firstSkinned(
  scene: Group,
  match: (material: string) => boolean,
): SkinnedMesh | null {
  let found: SkinnedMesh | null = null;
  scene.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh || found) return;
    const material = Array.isArray(mesh.material)
      ? mesh.material[0]
      : mesh.material;
    if (material && match(material.name)) found = mesh;
  });
  return found;
}

export class PersonAssets {
  state: AssetState = "idle";
  readonly bodies = new Map<Gender, LoadedBody>();
  readonly hairs = new Map<HairId | "Hair_Beard", LoadedHair>();
  readonly clips = new Map<string, AnimationClip>();
  private readonly skins = new Map<string, Texture>();
  private readonly extra = new Map<string, Texture>();
  private loading: Promise<void> | null = null;
  private disposed = false;

  constructor(private readonly base: string = PEOPLE_URL) {}

  get ready(): boolean {
    return this.state === "ready";
  }

  /** Starts loading once; the promise never rejects (failure is a state). */
  load(): Promise<void> {
    if (!this.loading) {
      this.state = "loading";
      this.loading = this.run().then(
        () => {
          if (!this.disposed) this.state = "ready";
        },
        () => {
          if (!this.disposed) this.state = "failed";
        },
      );
    }
    return this.loading;
  }

  skin(gender: Gender, map: SkinMap): Texture | null {
    return this.skins.get(`${gender}-${map}`) ?? null;
  }

  /** The strand map of a hair model (the long styles use the second one). */
  hairMap(id: HairId | "Hair_Beard"): Texture | null {
    const long = id === "Hair_Buns" || id === "Hair_Long";
    return this.extra.get(long ? "hair-2" : "hair-1") ?? null;
  }

  eyeMap(): Texture | null {
    return this.extra.get("eyes") ?? null;
  }

  /** The eyebrows of each body use the strand map that came with it. */
  browMap(gender: Gender): Texture | null {
    return this.extra.get(gender === "female" ? "hair-2" : "hair-1") ?? null;
  }

  dispose(): void {
    this.disposed = true;
    for (const t of [...this.skins.values(), ...this.extra.values()])
      t.dispose();
    this.skins.clear();
    this.extra.clear();
    for (const b of this.bodies.values()) {
      b.body.geometry.dispose();
      b.eyes?.geometry.dispose();
      b.brows?.geometry.dispose();
    }
    for (const h of this.hairs.values()) h.geometry.dispose();
    this.bodies.clear();
    this.hairs.clear();
    this.clips.clear();
  }

  // ---- internals ------------------------------------------------------------

  private async run(): Promise<void> {
    const gltf = new GLTFLoader();
    const textures = new TextureLoader();
    const url = (path: string) => `${this.base}${path}`;
    const texture = async (
      path: string,
      key: string,
      into: Map<string, Texture>,
    ) => {
      const tex = await textures.loadAsync(url(path));
      tex.flipY = false;
      tex.colorSpace = SRGBColorSpace;
      tex.anisotropy = 4;
      if (this.disposed) tex.dispose();
      else into.set(key, tex);
    };

    const required = Promise.all([
      this.loadBody("female", gltf),
      this.loadBody("male", gltf),
      this.loadClips(gltf),
    ]);
    // Best effort: a person without hair or a skin map is still a person.
    const optional = Promise.allSettled([
      ...(["female", "male"] as const).flatMap((g) =>
        (["light", "dark"] as const).map((m) =>
          texture(`characters/skin-${g}-${m}.jpg`, `${g}-${m}`, this.skins),
        ),
      ),
      texture("characters/eyes.png", "eyes", this.extra),
      texture("hair/hair-1.jpg", "hair-1", this.extra),
      texture("hair/hair-2.jpg", "hair-2", this.extra),
      ...HAIR_IDS.map((id) => this.loadHair(id, gltf)),
    ]);
    await required;
    await optional;
  }

  private async loadBody(gender: Gender, loader: GLTFLoader): Promise<void> {
    const gltf = await loader.loadAsync(`${this.base}characters/${gender}.glb`);
    const scene = gltf.scene;
    const body = firstSkinned(scene, (m) => m.startsWith("MI_Superhero"));
    if (!body) throw new Error(`No body mesh in the ${gender} model`);
    const eyes = firstSkinned(scene, (m) => m === "MI_Eyes");
    const brows = firstSkinned(scene, (m) => m.startsWith("MI_Hair"));
    body.geometry.computeBoundingBox();
    const box = body.geometry.boundingBox ?? new Box3();
    const eyeBox = new Box3();
    if (eyes) {
      eyes.geometry.computeBoundingBox();
      if (eyes.geometry.boundingBox) eyeBox.copy(eyes.geometry.boundingBox);
    }
    this.bodies.set(gender, {
      scene,
      body,
      eyes,
      brows,
      boneNames: body.skeleton.bones.map((b) => b.name),
      height: Math.max(0.5, box.max.y - box.min.y),
      eyeBox,
    });
  }

  private async loadHair(
    id: HairId | "Hair_Beard",
    loader: GLTFLoader,
  ): Promise<void> {
    const gltf = await loader.loadAsync(`${this.base}hair/${id}.glb`);
    const mesh = firstSkinned(gltf.scene, () => true);
    if (!mesh) throw new Error(`No mesh in ${id}`);
    this.hairs.set(id, {
      geometry: mesh.geometry,
      boneNames: mesh.skeleton.bones.map((b) => b.name),
      boneInverses: mesh.skeleton.boneInverses,
      bindMatrix: mesh.bindMatrix,
    });
  }

  private async loadClips(loader: GLTFLoader): Promise<void> {
    const gltf = await loader.loadAsync(`${this.base}${CLIP_FILE}`);
    for (const clip of gltf.animations) this.clips.set(clip.name, clip);
    if (this.clips.size === 0) throw new Error("The clip file has no clips");
  }
}
