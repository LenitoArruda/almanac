import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CircleGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  SphereGeometry,
  Vector3,
  type Texture,
} from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Appearance, AppearanceKey, PoseId } from "../appearance";
import type { RobotModel } from "../robots";
import { makeFaceTexture } from "./glyphs";
import type { Palette } from "./materials";

/**
 * One robot, built from code: a glossy toy-like figure with a visor face, two
 * arms and an antenna (the glyph plate floats above it as a page element). Every state changes the pose, the
 * face and the glyph (CA2), and they blend smoothly (CA3). Geometry and textures
 * are shared through `RobotKit`, so 30 robots add little memory.
 */

/** Joint values a pose asks for; arms are `x` = pitch (0 down, -3 up) and `z` = outward. */
type Joints = {
  lean: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  lx: number;
  lz: number;
  rx: number;
  rz: number;
  hop: number;
  shake: number;
  breathe: number;
};

const REST_ARM = -1.15;

const joints = (over: Partial<Joints> = {}): Joints => ({
  lean: 0,
  headPitch: 0,
  headYaw: 0,
  headRoll: 0,
  lx: REST_ARM,
  lz: 0.12,
  rx: REST_ARM,
  rz: 0.12,
  hop: 0,
  shake: 0,
  breathe: 0.012,
  ...over,
});

/** The joints a pose wants at time `t` (seconds); the rig eases towards them. */
export function poseJoints(pose: PoseId, t: number): Joints {
  const s = Math.sin;
  switch (pose) {
    case "idle":
      return joints({
        headYaw: s(t * 0.6) * 0.18,
        headPitch: s(t * 0.4) * 0.04,
      });
    case "sleep":
      return joints({
        lean: 0.22,
        headPitch: 0.78,
        lx: -0.55,
        rx: -0.55,
        breathe: 0.03 + s(t * 1.2) * 0.012,
      });
    case "wake":
      return joints({ headPitch: s(t * 3) * 0.16, lx: -0.9, rx: -0.9 });
    case "plan":
      return joints({
        headRoll: 0.2,
        headYaw: 0.15,
        rx: -2.25 + s(t * 3) * 0.06,
        rz: 0.05,
        lx: -1.3,
      });
    case "wave":
      return joints({
        headRoll: s(t * 1.5) * 0.1,
        rx: -2.85,
        rz: 0.25 + s(t * 7) * 0.45,
      });
    case "reject":
      return joints({
        headYaw: s(t * 8) * 0.5,
        lx: -0.35,
        rx: -0.35,
        headPitch: 0.1,
      });
    case "scan":
      return joints({ headYaw: s(t * 1.8) * 0.95, lean: 0.04 });
    case "think":
      return joints({
        headRoll: -0.25,
        headPitch: -0.12 + s(t * 1.1) * 0.05,
        rx: -2.3,
        rz: 0.05,
        lx: -1.35,
        lz: -0.25,
      });
    case "type":
      return joints({
        headPitch: 0.14,
        lx: REST_ARM + s(t * 17) * 0.16,
        rx: REST_ARM + s(t * 17 + Math.PI) * 0.16,
        lean: 0.06,
      });
    case "lean":
      return joints({ lean: 0.34, headPitch: 0.22, lx: -1.3, rx: -1.3 });
    case "sway":
      return joints({
        headRoll: s(t * 2) * 0.22,
        headYaw: s(t * 2 + 1) * 0.3,
        lx: REST_ARM + s(t * 2) * 0.35,
        rx: REST_ARM - s(t * 2) * 0.35,
      });
    case "cheer":
      return joints({
        lx: -3.0 + s(t * 6) * 0.2,
        rx: -3.0 - s(t * 6) * 0.2,
        lz: 0.35,
        rz: 0.35,
        hop: Math.abs(s(t * 6)) * 0.14,
        headPitch: -0.18,
      });
    case "slump":
      return joints({
        lean: 0.45,
        headPitch: 0.58,
        lx: -0.25,
        rx: -0.25,
        breathe: 0.03 + s(t * 0.9) * 0.01,
      });
    case "tremble":
      return joints({
        lx: -0.8,
        rx: -0.8,
        lz: 0.7,
        rz: 0.7,
        shake: 1,
        headPitch: -0.1,
      });
    case "cross":
      return joints({
        lx: -1.55,
        rx: -1.55,
        lz: -0.9,
        rz: -0.9,
        lean: -0.06,
        headYaw: s(t * 0.8) * 0.1,
      });
  }
}

/** Joints while walking: leaning into the step, arms swinging against each other, a small bounce. */
export function walkJoints(t: number): Joints {
  const swing = Math.sin(t * 9);
  return joints({
    lean: 0.12,
    headPitch: 0.05,
    lx: REST_ARM + swing * 0.55,
    rx: REST_ARM - swing * 0.55,
    hop: Math.abs(swing) * 0.06,
    breathe: 0.008,
  });
}

/** Shared, per-engine resources for all robots. */
export class RobotKit {
  readonly geo: Record<string, BufferGeometry>;
  readonly glow: CanvasTexture;
  private readonly faces = new Map<AppearanceKey, Texture>();

  constructor(readonly detail: 1 | 2) {
    const seg = detail === 2 ? 1 : 0;
    this.geo = {
      torso: new CapsuleGeometry(0.27, 0.34, 4 + seg * 4, 10 + seg * 8),
      head: new RoundedBoxGeometry(
        0.76,
        0.56,
        0.58,
        detail === 2 ? 4 : 2,
        0.14,
      ),
      visor: new PlaneGeometry(0.6, 0.3),
      arm: merged([
        new CapsuleGeometry(0.07, 0.3, 3 + seg * 2, 8 + seg * 4).translate(
          0,
          -0.2,
          0,
        ),
        new SphereGeometry(0.095, 8 + seg * 6, 6 + seg * 4).translate(
          0,
          -0.42,
          0,
        ),
      ]),
      legs: merged(
        [-1, 1].flatMap((side) => [
          new CapsuleGeometry(0.1, 0.4, 3, 8 + seg * 4)
            .rotateX(Math.PI / 2)
            .translate(side * 0.16, 0.62, 0.28),
          new CapsuleGeometry(0.1, 0.4, 3, 8 + seg * 4).translate(
            side * 0.16,
            0.3,
            0.55,
          ),
        ]),
      ),
      ears: merged(
        [-1, 1].map((side) =>
          new CylinderGeometry(0.09, 0.09, 0.08, 12)
            .rotateZ(Math.PI / 2)
            .translate(side * 0.4, 0.28, 0),
        ),
      ),
      stem: new CylinderGeometry(0.02, 0.02, 0.2, 6),
      bulb: new SphereGeometry(0.075, 10, 8),
      chest: new CircleGeometry(0.085, 16),
      aura: new CircleGeometry(1.15, 32),
      pick: new BoxGeometry(3, 2.6, 3.4),
    };
    const size = 128;
    const el = document.createElement("canvas");
    el.width = el.height = size;
    const ctx = el.getContext("2d");
    if (ctx) {
      const g = ctx.createRadialGradient(
        size / 2,
        size / 2,
        0,
        size / 2,
        size / 2,
        size / 2,
      );
      g.addColorStop(0, "rgba(255,255,255,0.85)");
      g.addColorStop(0.6, "rgba(255,255,255,0.25)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }
    this.glow = new CanvasTexture(el);
  }

  face(a: Appearance): Texture {
    let tex = this.faces.get(a.key);
    if (!tex) {
      tex = makeFaceTexture(a.face, a.color);
      this.faces.set(a.key, tex);
    }
    return tex;
  }

  dispose(): void {
    for (const g of Object.values(this.geo)) g.dispose();
    this.glow.dispose();
    for (const t of this.faces.values()) t.dispose();
  }
}

/** Rigid parts that share a material become one geometry: fewer draw calls per robot. */
function merged(parts: BufferGeometry[]): BufferGeometry {
  const flat = parts.map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (out !== g) g.dispose();
    return out;
  });
  const geometry = mergeGeometries(flat, false);
  for (const g of flat) g.dispose();
  if (!geometry) throw new Error("Could not merge geometries");
  return geometry;
}

const damp = (current: number, target: number, rate: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-rate * dt));

const KEYS: (keyof Joints)[] = [
  "lean",
  "headPitch",
  "headYaw",
  "headRoll",
  "lx",
  "lz",
  "rx",
  "rz",
  "hop",
  "shake",
  "breathe",
];

export class RobotRig {
  readonly root = new Group();
  /** Where the glyph plate and, later, the speech bubble hang (spec 028). */
  readonly anchors = { head: new Object3D() };
  readonly pickMesh: Mesh;
  /** Spot the robot rests at; the engine sets it from the desk (and 028 from the stations). */
  readonly home = new Vector3();
  /** Where the robot is heading; defaults to `home`. Ignored while `steered` (spec 028). */
  readonly target = new Vector3();
  /** The motion system sets `root.position` itself (spec 028), so the rig does not ease to `target`. */
  steered = false;
  /** Direction the body faces while steered (radians, `atan2(dx, dz)`). */
  heading = 0;
  /** The robot is walking now: swing the arms and bounce. */
  moving = false;
  /** `prefers-reduced-motion`: static poses, no pulse and no entrance animation. */
  reduced = false;
  /** 1 at the desk, 0 away from it: scales what hangs at the desk (hit volume, name plate, ring). */
  deskFactor = 1;

  model: RobotModel;
  private readonly lift = new Group();
  private readonly torso = new Group();
  private readonly head = new Group();
  private readonly armL = new Group();
  private readonly armR = new Group();
  private readonly antenna = new Group();
  private readonly aura: Mesh;
  private readonly accent: MeshStandardMaterial;
  private readonly faceMat: MeshBasicMaterial;
  private readonly auraMat: MeshBasicMaterial;
  private readonly current = joints();
  private walkBlend = 0;
  private age = 0;
  private leaving = false;
  private seed = Math.random() * 100;
  /** Called once the exit animation ends, so the engine can drop the rig. */
  onGone: (() => void) | null = null;

  constructor(
    model: RobotModel,
    private readonly kit: RobotKit,
    p: Palette,
  ) {
    this.model = model;
    const { geo } = kit;
    this.accent = new MeshStandardMaterial({
      color: model.appearance.color,
      emissive: model.appearance.color,
      emissiveIntensity: 1.2,
      roughness: 0.4,
    });
    this.faceMat = new MeshBasicMaterial({
      map: kit.face(model.appearance),
      toneMapped: false,
    });
    this.auraMat = new MeshBasicMaterial({
      map: kit.glow,
      color: model.appearance.color,
      transparent: true,
      opacity: 0.4,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    this.lift.scale.setScalar(1.2);
    this.root.add(this.lift);
    this.aura = new Mesh(geo.aura, this.auraMat);
    this.aura.rotation.x = -Math.PI / 2;
    this.aura.position.y = 0.025;
    this.aura.scale.set(1.5, 1.5, 1);
    this.root.add(this.aura);

    // Legs (seated: thighs forward, shins down), one mesh
    const legs = new Mesh(geo.legs, p.shell);
    legs.castShadow = true;
    this.lift.add(legs);

    // Torso
    this.torso.position.set(0, 0.7, 0);
    const torsoMesh = new Mesh(geo.torso, p.ceramic);
    torsoMesh.position.y = 0.26;
    torsoMesh.castShadow = true;
    const chest = new Mesh(geo.chest, this.accent);
    chest.position.set(0, 0.32, 0.272);
    this.torso.add(torsoMesh, chest);
    this.lift.add(this.torso);

    // Head
    this.head.position.set(0, 0.74, 0);
    const headMesh = new Mesh(geo.head, p.ceramic);
    headMesh.position.y = 0.28;
    headMesh.castShadow = true;
    const visor = new Mesh(geo.visor, this.faceMat);
    visor.position.set(0, 0.28, 0.292);
    this.head.add(headMesh, visor);
    const ears = new Mesh(geo.ears, this.accent);
    this.head.add(ears);
    this.antenna.position.set(0, 0.56, 0);
    const stem = new Mesh(geo.stem, p.joint);
    stem.position.y = 0.1;
    const bulb = new Mesh(geo.bulb, this.accent);
    bulb.position.y = 0.23;
    this.antenna.add(stem, bulb);
    this.head.add(this.antenna);
    this.torso.add(this.head);

    // Arms hang from the shoulders
    for (const [pivot, side] of [
      [this.armL, -1],
      [this.armR, 1],
    ] as const) {
      pivot.position.set(side * 0.36, 0.5, 0);
      const arm = new Mesh(geo.arm, p.ceramic);
      arm.castShadow = true;
      pivot.add(arm);
      this.torso.add(pivot);
    }

    // Floating glyph plate and the point 028 hangs the bubble from
    this.anchors.head.position.set(0, 2.85, 0);
    this.root.add(this.anchors.head);

    // Invisible hit volume: the robot, its desk and its chair
    this.pickMesh = new Mesh(
      geo.pick,
      new MeshBasicMaterial({ visible: false }),
    );
    this.pickMesh.position.set(0, 1.1, 1.2);
    this.pickMesh.userData.robotId = model.id;
    this.root.add(this.pickMesh);

    this.root.scale.setScalar(0.001);
    this.apply(model);
  }

  /** Switches to a new name/appearance; the pose eases over in `update`. */
  apply(model: RobotModel): void {
    const a = model.appearance;
    this.model = model;
    this.accent.color.setHex(a.color);
    this.accent.emissive.setHex(a.color);
    this.auraMat.color.setHex(a.color);
    this.faceMat.map = this.kit.face(a);
    this.faceMat.needsUpdate = true;
  }

  /** World position of the head anchor, for labels, bubbles and lines. */
  headWorld(out: Vector3): Vector3 {
    return this.anchors.head.getWorldPosition(out);
  }

  despawn(): void {
    this.leaving = true;
  }

  /** The robot was told to leave and is on its exit animation. */
  get isLeaving(): boolean {
    return this.leaving;
  }

  update(dt: number, time: number): void {
    // Entrance and exit scale
    if (this.leaving) {
      const next = Math.max(0, this.root.scale.x - dt * 3);
      this.root.scale.setScalar(Math.max(next, 0.001));
      if (next <= 0) {
        this.onGone?.();
        return;
      }
    } else if (this.age < 1) {
      this.age = this.reduced ? 1 : Math.min(1, this.age + dt * 2.2);
      const e = 1 - Math.pow(1 - this.age, 3);
      this.root.scale.setScalar(
        Math.max(0.001, e * (1 + Math.sin(e * Math.PI) * 0.15)),
      );
    }

    // Ease to the target, unless the motion system walks the robot itself (028)
    if (!this.steered) {
      const to = this.target;
      this.root.position.x = damp(this.root.position.x, to.x, 6, dt);
      this.root.position.z = damp(this.root.position.z, to.z, 6, dt);
    }
    const away = Math.hypot(
      this.root.position.x - this.home.x,
      this.root.position.z - this.home.z,
    );
    this.deskFactor = Math.min(1, Math.max(0, 1 - away / 1.5));
    this.pickMesh.position.z = 1.2 * this.deskFactor;
    // Turn the body to its heading by the shortest way
    const turn = Math.atan2(
      Math.sin(this.heading - this.lift.rotation.y),
      Math.cos(this.heading - this.lift.rotation.y),
    );
    this.lift.rotation.y += turn * (1 - Math.exp(-10 * dt));

    // Pose
    const a = this.model.appearance;
    // With reduced motion the clock stands still: every pose is a held frame.
    const t = this.reduced ? this.seed : time + this.seed;
    this.walkBlend = damp(this.walkBlend, this.moving ? 1 : 0, 12, dt);
    const want = poseJoints(a.pose, t);
    if (this.walkBlend > 0.01) {
      const walk = walkJoints(time + this.seed);
      for (const k of KEYS) want[k] += (walk[k] - want[k]) * this.walkBlend;
    }
    for (const k of KEYS)
      this.current[k] = damp(this.current[k], want[k], 9, dt);
    const c = this.current;
    const jitter =
      c.shake * (Math.sin(t * 61) * 0.03 + Math.sin(t * 43) * 0.02);
    this.torso.rotation.x = c.lean;
    this.torso.position.y = 0.7 + Math.sin(t * 1.7) * c.breathe;
    this.torso.position.x = jitter;
    this.head.rotation.set(c.headPitch, c.headYaw + jitter * 6, c.headRoll);
    this.armL.rotation.set(c.lx + jitter * 3, 0, -c.lz);
    this.armR.rotation.set(c.rx - jitter * 3, 0, c.rz);
    this.lift.position.y = c.hop;
    this.antenna.rotation.set(
      Math.sin(t * 2.3) * 0.12,
      0,
      Math.sin(t * 3.1) * 0.16,
    );

    // Glow: running states pulse, the rest is steady
    const pulse = a.active
      ? this.reduced
        ? 0.75
        : 0.5 + 0.5 * Math.sin(time * 4 + this.seed)
      : 0.35;
    this.accent.emissiveIntensity =
      a.pose === "sleep" ? 0.25 : 0.9 + pulse * 1.3;
    this.auraMat.opacity = a.pose === "sleep" ? 0.12 : 0.22 + pulse * 0.3;
  }

  dispose(): void {
    this.accent.dispose();
    this.faceMat.dispose();
    this.auraMat.dispose();
    (this.pickMesh.material as MeshBasicMaterial).dispose();
  }
}
