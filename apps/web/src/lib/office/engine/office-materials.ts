import {
  AdditiveBlending,
  Color,
  DoubleSide,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type CanvasTexture,
  type Material,
  type Texture,
} from "three";
import type { FloorKind, Tone } from "../scene-plan";
import type { SceneTheme } from "./materials";
import {
  artTexture,
  carpetTexture,
  gameScreenTexture,
  kanbanTexture,
  plateTexture,
  screenTexture,
  signTexture,
  skyTexture,
  tileTexture,
  whiteboardTexture,
} from "./textures";

/**
 * The materials of the furnished office (spec 031), next to the shared `Palette`
 * (which keeps the materials the people and the robots use). Kenney models come
 * with unlit materials, so none of them is used: each Kenney material name maps
 * to a lit one here, shared by every piece, which also lets the static pieces
 * merge into a handful of meshes. The theme (light or dark) only changes the
 * sky, the lamps and the beams; the lighting does the rest.
 */

type Style = {
  color: number;
  roughness: number;
  metalness?: number;
  emissive?: number;
  opacity?: number;
};

/** Kenney material name to a lit material. The colours keep the kit's soft, flat look. */
const KIT_STYLE: Record<string, Style> = {
  wood: { color: 0xdca173, roughness: 0.55 },
  woodDark: { color: 0xa9774f, roughness: 0.6 },
  metal: { color: 0xc3d3d6, roughness: 0.35, metalness: 0.55 },
  metalDark: { color: 0x3f4a55, roughness: 0.5, metalness: 0.3 },
  metalMedium: { color: 0x5c6f78, roughness: 0.45, metalness: 0.4 },
  metalLight: { color: 0xeaf1ef, roughness: 0.4, metalness: 0.2 },
  carpetBlue: { color: 0x5b84dd, roughness: 0.95 },
  carpetDarker: { color: 0x9b4c49, roughness: 0.95 },
  carpetWhite: { color: 0xf4f6f4, roughness: 0.9 },
  fur: { color: 0xa5754c, roughness: 1 },
  glass: { color: 0xb2d3c4, roughness: 0.1, opacity: 0.45 },
  lamp: { color: 0xfff1c0, roughness: 0.5, emissive: 0xffd98a },
  plant: { color: 0x4cae6a, roughness: 0.7 },
  _defaultMat: { color: 0xf1f1ee, roughness: 0.6 },
};

/** What the Kenney `carpet` material (the sofa and chair fabric) becomes. */
const TONE: Record<Tone, number> = {
  teal: 0x3f7f88,
  coral: 0xd46a5a,
  navy: 0x3a4a7a,
  mustard: 0xd9a93a,
  sage: 0x7ca37c,
};

export class OfficeMaterials {
  private readonly kitMaterials = new Map<string, MeshStandardMaterial>();
  private readonly floors = new Map<FloorKind, MeshStandardMaterial>();
  private readonly screenMaps: (CanvasTexture | null)[] = [];
  private readonly owned: Texture[] = [];
  private readonly lamps: MeshStandardMaterial[] = [];
  private skyMap: CanvasTexture | null = null;
  private readonly signs = new Map<string, MeshBasicMaterial>();
  private readonly pictures = new Map<string, MeshStandardMaterial>();
  private readonly paints = new Map<number, MeshStandardMaterial>();
  private tvMaterial: MeshStandardMaterial | null = null;
  private tvMap: CanvasTexture | null = null;

  readonly sky = new MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  /** A slanted pane of light from each window. */
  readonly beam = new MeshBasicMaterial({
    color: 0xfff0c8,
    transparent: true,
    opacity: 0.07,
    vertexColors: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    toneMapped: false,
  });
  readonly curtain = new MeshStandardMaterial({
    color: 0xd9d2c4,
    roughness: 1,
    side: DoubleSide,
  });
  readonly frame = new MeshStandardMaterial({
    color: 0x2f3442,
    roughness: 0.5,
  });
  readonly boardFrame = new MeshStandardMaterial({
    color: 0xc2c7d0,
    roughness: 0.4,
    metalness: 0.5,
  });
  readonly cushion = new MeshStandardMaterial({
    color: 0x6d4b34,
    roughness: 0.7,
  });
  readonly tableTop = new MeshStandardMaterial({
    color: 0xe9e4d8,
    roughness: 0.35,
  });

  constructor() {
    this.sky.color = new Color(0xffffff);
  }

  /** A lit material for a Kenney material name; `tone` recolours the fabric. */
  kit(name: string, tone?: Tone): MeshStandardMaterial {
    const key = `${name}|${name === "carpet" ? (tone ?? "coral") : ""}`;
    const known = this.kitMaterials.get(key);
    if (known) return known;
    const style: Style =
      name === "carpet"
        ? { color: TONE[tone ?? "coral"], roughness: 0.95 }
        : (KIT_STYLE[name] ?? { color: 0xe4e4e0, roughness: 0.7 });
    const material = new MeshStandardMaterial({
      color: style.color,
      roughness: style.roughness,
      metalness: style.metalness ?? 0,
    });
    if (style.emissive !== undefined) {
      material.emissive = new Color(style.emissive);
      material.emissiveIntensity = 1.2;
      this.lamps.push(material);
    }
    if (style.opacity !== undefined) {
      material.transparent = true;
      material.opacity = style.opacity;
      material.depthWrite = false;
    }
    this.kitMaterials.set(key, material);
    return material;
  }

  /** The floor of a zone: carpet under the desks, steel plates at the tools, tiles in the pantry. */
  floor(kind: FloorKind): MeshStandardMaterial {
    const known = this.floors.get(kind);
    if (known) return known;
    const make = (
      map: CanvasTexture | null,
      color: number,
      roughness = 0.95,
    ) => {
      if (map) this.owned.push(map);
      const material = new MeshStandardMaterial({
        color: map ? 0xffffff : color,
        map,
        roughness,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      this.floors.set(kind, material);
      return material;
    };
    switch (kind) {
      case "deskRug":
        return make(carpetTexture(0x5b6b9a, { border: 0x7a8abf }), 0x5b6b9a);
      case "toolsFloor":
        return make(plateTexture(), 0x4b525f, 0.55);
      case "managerFloor":
        return make(carpetTexture(0x6e4a3a, { border: 0x93654f }), 0x6e4a3a);
      case "loungeFloor":
        return make(carpetTexture(0x4d6a72, { tile: true }), 0x4d6a72);
      case "gameFloor":
        return make(carpetTexture(0x3a4670, { tile: true }), 0x3a4670);
      case "kitchenFloor":
        return make(tileTexture(0xcdbb98, 0xefe5cf), 0xe2d6bb, 0.4);
      default:
        return make(tileTexture(0xb9c0c7, 0xeceff1), 0xd8dde0, 0.4);
    }
  }

  /** A flat lit material of one colour, shared by every piece built in code (the game tables, the small things). */
  paint(color: number, roughness = 0.6): MeshStandardMaterial {
    const key = color * 8 + Math.round(roughness * 7);
    const known = this.paints.get(key);
    if (known) return known;
    const material = new MeshStandardMaterial({ color, roughness });
    this.paints.set(key, material);
    return material;
  }

  /**
   * The lit screen of the television of the game room (spec 036). Its picture is
   * returned too, so the ambient system can scroll it (and hold it still with
   * reduced motion).
   */
  tv(): { material: MeshStandardMaterial; map: CanvasTexture | null } {
    if (!this.tvMaterial) {
      this.tvMap = gameScreenTexture();
      if (this.tvMap) this.owned.push(this.tvMap);
      this.tvMaterial = new MeshStandardMaterial({
        color: 0x05060a,
        emissive: 0xffffff,
        emissiveMap: this.tvMap,
        emissiveIntensity: this.tvMap ? 1.3 : 0,
        roughness: 0.3,
      });
      if (!this.tvMap) this.tvMaterial.color.set(0x1b2548);
    }
    return { material: this.tvMaterial, map: this.tvMap };
  }

  /** Shared content textures for the screens: four variants, tinted by each screen's colour. */
  screenMap(variant: number): CanvasTexture | null {
    const i = ((variant % 4) + 4) % 4;
    if (this.screenMaps[i] === undefined) {
      const tex = screenTexture(i);
      if (tex) this.owned.push(tex);
      this.screenMaps[i] = tex;
    }
    return this.screenMaps[i] ?? null;
  }

  /** Every content texture, so the ambient system can scroll them. */
  screenMapsInUse(): CanvasTexture[] {
    return this.screenMaps.filter((t): t is CanvasTexture => Boolean(t));
  }

  sign(text: string, color: number): MeshBasicMaterial {
    const key = `${text}|${color}`;
    const known = this.signs.get(key);
    if (known) return known;
    const map = signTexture(text, color);
    if (map) this.owned.push(map);
    const material = new MeshBasicMaterial({
      map,
      color: map ? 0xffffff : 0x2b3040,
    });
    this.signs.set(key, material);
    return material;
  }

  /** A picture for the wall: `art:<seed>`, `whiteboard` or `kanban`. */
  picture(kind: string): MeshStandardMaterial {
    const known = this.pictures.get(kind);
    if (known) return known;
    const map =
      kind === "whiteboard"
        ? whiteboardTexture()
        : kind === "kanban"
          ? kanbanTexture()
          : artTexture(Number(kind.split(":")[1] ?? 1));
    if (map) this.owned.push(map);
    const material = new MeshStandardMaterial({
      map,
      color: map ? 0xffffff : 0xf1ebdd,
      roughness: kind === "whiteboard" ? 0.25 : 0.8,
    });
    this.pictures.set(kind, material);
    return material;
  }

  setTheme(theme: SceneTheme): void {
    const dark = theme === "dark";
    this.skyMap?.dispose();
    this.skyMap = skyTexture(dark);
    this.sky.map = this.skyMap;
    this.sky.color.set(this.skyMap ? 0xffffff : dark ? 0x1b2a52 : 0xbfe0ff);
    this.sky.needsUpdate = true;
    this.beam.color.set(dark ? 0x9db6ff : 0xfff0c8);
    this.beam.opacity = dark ? 0.035 : 0.075;
    this.curtain.color.set(dark ? 0x8d90a3 : 0xd9d2c4);
    for (const lamp of this.lamps) lamp.emissiveIntensity = dark ? 2.2 : 0.9;
  }

  all(): Material[] {
    return [
      this.sky,
      this.beam,
      this.curtain,
      this.frame,
      this.boardFrame,
      this.cushion,
      this.tableTop,
      ...this.kitMaterials.values(),
      ...this.floors.values(),
      ...this.signs.values(),
      ...this.pictures.values(),
      ...this.paints.values(),
      ...(this.tvMaterial ? [this.tvMaterial] : []),
    ];
  }

  dispose(): void {
    for (const m of this.all()) m.dispose();
    this.skyMap?.dispose();
    for (const t of this.owned) t.dispose();
    this.kitMaterials.clear();
    this.floors.clear();
    this.signs.clear();
    this.pictures.clear();
    this.paints.clear();
    this.tvMaterial = null;
    this.tvMap = null;
    this.screenMaps.length = 0;
    this.owned.length = 0;
  }
}
