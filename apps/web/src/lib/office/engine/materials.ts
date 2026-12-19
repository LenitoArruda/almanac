import {
  Color,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  RepeatWrapping,
  type CanvasTexture,
  type Material,
  type Texture,
} from "three";
import { makeFloorTexture } from "./glyphs";

export type SceneTheme = "light" | "dark";

/**
 * The shared materials of the scene. One physically based set for the whole
 * office keeps a single art direction (a glossy, soft "toy" look) and lets all
 * robots and desks reuse the same materials, which keeps draw calls low.
 */
export class Palette {
  readonly floor = new MeshPhysicalMaterial({
    roughness: 0.55,
    metalness: 0,
    clearcoat: 0.35,
    clearcoatRoughness: 0.4,
  });
  readonly slab = new MeshStandardMaterial({ color: 0x2b2f3a, roughness: 0.8 });
  readonly wall = new MeshStandardMaterial({ color: 0xf0ece4, roughness: 0.9 });
  readonly wallTrim = new MeshStandardMaterial({
    color: 0x3b4254,
    roughness: 0.6,
  });
  readonly glass = new MeshPhysicalMaterial({
    color: 0xcfe8f5,
    roughness: 0.05,
    transmission: 0,
    transparent: true,
    opacity: 0.28,
    metalness: 0,
    clearcoat: 1,
    depthWrite: false,
  });
  readonly wood = new MeshStandardMaterial({
    color: 0xc89a62,
    roughness: 0.52,
  });
  readonly woodDark = new MeshStandardMaterial({
    color: 0x6d4b34,
    roughness: 0.6,
  });
  readonly metal = new MeshStandardMaterial({
    color: 0x8c93a3,
    roughness: 0.35,
    metalness: 0.85,
  });
  readonly plastic = new MeshStandardMaterial({
    color: 0x2a2f3b,
    roughness: 0.45,
  });
  readonly fabric = new MeshStandardMaterial({
    color: 0x3f6e78,
    roughness: 0.95,
  });
  readonly fabricAlt = new MeshStandardMaterial({
    color: 0xd46a5a,
    roughness: 0.95,
  });
  readonly rug = new MeshStandardMaterial({ color: 0x5b6b9a, roughness: 1 });
  readonly leaf = new MeshStandardMaterial({ color: 0x3f9a58, roughness: 0.7 });
  readonly leafLight = new MeshStandardMaterial({
    color: 0x6cc27a,
    roughness: 0.7,
  });
  readonly pot = new MeshStandardMaterial({ color: 0xc8704c, roughness: 0.8 });
  readonly paper = new MeshStandardMaterial({
    color: 0xf6f3ec,
    roughness: 0.9,
  });
  readonly mug = new MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.3 });
  readonly water = new MeshPhysicalMaterial({
    color: 0x7fc4ff,
    roughness: 0.05,
    transparent: true,
    opacity: 0.55,
  });
  readonly sky = new MeshBasicMaterial({ color: 0xbfe0ff, toneMapped: false });
  readonly lamp = new MeshStandardMaterial({
    color: 0xfff1cc,
    emissive: 0xffd98a,
    emissiveIntensity: 1.6,
  });
  readonly ceramic = new MeshPhysicalMaterial({
    color: 0xf4f6fa,
    roughness: 0.28,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
  });
  readonly shell = new MeshPhysicalMaterial({
    color: 0x2c3447,
    roughness: 0.3,
    metalness: 0.3,
    clearcoat: 0.6,
  });
  readonly joint = new MeshStandardMaterial({
    color: 0x555c6e,
    roughness: 0.4,
    metalness: 0.7,
  });
  /** Selection and hover rings: drawn bright, so bloom makes them glow. */
  readonly ring = new MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
    transparent: true,
  });
  readonly hoverRing = new MeshBasicMaterial({
    color: 0xffffff,
    toneMapped: false,
    transparent: true,
    opacity: 0.45,
  });

  private floorTexture: CanvasTexture | null = null;
  private owned: Texture[] = [];

  constructor() {
    this.sky.color = new Color(0xbfe0ff);
  }

  all(): Material[] {
    return Object.values(this).filter(
      (v): v is Material => (v as Material)?.isMaterial === true,
    );
  }

  setTheme(theme: SceneTheme): void {
    const dark = theme === "dark";
    this.floorTexture?.dispose();
    this.floorTexture = makeFloorTexture(dark);
    this.floorTexture.wrapS = this.floorTexture.wrapT = RepeatWrapping;
    this.floor.map = this.floorTexture;
    this.floor.color.set(dark ? 0xb9c0d6 : 0xffffff);
    this.floor.needsUpdate = true;
    this.wall.color.set(dark ? 0x7d8396 : 0xf0ece4);
    this.rug.color.set(dark ? 0x4a5782 : 0x6f80b4);
    this.sky.color.set(dark ? 0x1b2a52 : 0xbfe0ff);
    this.lamp.emissiveIntensity = dark ? 2.4 : 1.2;
  }

  /** Scales the floor texture so planks keep their size on any floor area. */
  fitFloor(width: number, depth: number): void {
    this.floorTexture?.repeat.set(width / 9, depth / 9);
  }

  setReflections(on: boolean): void {
    this.floor.clearcoat = on ? 0.35 : 0;
    this.ceramic.clearcoat = on ? 1 : 0;
    this.shell.clearcoat = on ? 0.6 : 0;
    for (const m of this.all()) m.needsUpdate = true;
  }

  dispose(): void {
    for (const m of this.all()) m.dispose();
    this.floorTexture?.dispose();
    for (const t of this.owned) t.dispose();
  }
}
