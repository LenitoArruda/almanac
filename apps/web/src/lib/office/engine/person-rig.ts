import {
  AdditiveBlending,
  AnimationAction,
  AnimationMixer,
  BoxGeometry,
  Bone,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Group,
  LoopRepeat,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Material,
} from "three";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { RobotModel } from "../robots";
import type { Gender, PersonStyle } from "../people";
import {
  PersonAssets,
  type LoadedBody,
  type LoadedHair,
} from "./person-assets";
import { buildShell, mergeShells, type Garment } from "./person-shells";
import { gestureClip, gestureJoints, type Gesture } from "./person-gestures";
import {
  PHONE_ARM,
  PHONE_EASE,
  PhoneParts,
  PhoneProp,
  clipRest,
  phoneJoints,
} from "./phone-prop";
import {
  CLIP_NAMES,
  JOINT_BONES,
  JOINT_ORDER,
  clipFor,
  gaitFor,
  poseSpecOf,
  type ActivityPoseId,
  type ClipId,
  type Euler3,
  type JointKey,
} from "./person-poses";

/**
 * One agent as a person (spec 030). While the pack loads, or if it never does, a
 * plain stand-in figure takes the place (CA6); once it is there the person is a
 * skinned body in clothes made from the body mesh, with hair, a skeleton and the
 * pack's clips. The pose of each state is a base clip plus a few bone rotations
 * (`person-poses.ts`). Geometry and textures are shared through `PersonKit`.
 */

/**
 * Average adult height the `height` of a style scales (scene units). A little
 * taller than life so the person reads above the monitor from the camera.
 */
const HEIGHT_M: Record<Gender, number> = { female: 1.86, male: 1.98 };
/** Seated: how far the pelvis sits behind the root in the sit clip, and the lift onto the chair. */
const SEAT_SHIFT = 0.22;
const SEAT_LIFT = 0.09;
const STAND_SHIFT = 0.04;
/** Seconds to blend one clip into the next: slow enough that a change of state does not snap. */
const FADE = 0.7;
/** How fast the bone rotations of a pose ease to a new pose (per second; ~0.3 s to settle most of the way). */
const POSE_EASE = 3.5;
/** The poses of the games (spec 038) follow the match clock closely, so the paddle meets the ball; it blends in from the slow ease. */
const PLAY_EASE = 12;
/** How fast the figure settles onto the seat or gets up (per second; ~1 s to sit, so a person sits down at a human pace). */
const SEAT_EASE = 3;
/** Fastest a person turns round (radians per second). */
const MAX_TURN = 2.5;

const damp = (current: number, target: number, rate: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-rate * dt));

/** Shared, per-engine resources for all people. */
export class PersonKit {
  readonly geo: Record<string, BufferGeometry>;
  readonly glow: CanvasTexture;
  readonly eyes = new MeshStandardMaterial({ roughness: 0.3 });
  /** What a person holds while eating or drinking (spec 037), built here: a bun and a cup. */
  readonly food = new MeshStandardMaterial({ color: 0xd9a066, roughness: 0.8 });
  readonly cup = new MeshStandardMaterial({ color: 0xf1ede4, roughness: 0.45 });
  /** The phone of spec 039, built in code. */
  readonly phone = new PhoneParts();
  readonly lens = new MeshStandardMaterial({
    color: 0x1b1d22,
    roughness: 0.35,
    metalness: 0.4,
  });
  private readonly shells = new Map<string, BufferGeometry>();
  private readonly hairs = new Map<string, LoadedHair>();

  constructor(
    readonly detail: 1 | 2,
    readonly assets: PersonAssets,
  ) {
    const seg = detail === 2 ? 1 : 0;
    this.geo = {
      torso: new CapsuleGeometry(0.2, 0.5, 4 + seg * 4, 10 + seg * 8),
      head: new SphereGeometry(0.15, 10 + seg * 6, 8 + seg * 4),
      aura: new CircleGeometry(1.15, 32),
      pick: new BoxGeometry(3, 2.6, 3.4),
      glasses: glassesGeometry(),
      bun: new SphereGeometry(0.05, 10, 8).scale(1, 0.7, 1),
      cup: new CylinderGeometry(0.042, 0.032, 0.1, 12),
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

  /** The shell of a garment on a gender's body, cut once and shared. */
  shell(gender: Gender, garment: Garment): BufferGeometry | null {
    const body = this.assets.bodies.get(gender);
    if (!body) return null;
    const key = `${gender}:${garment}`;
    let geometry = this.shells.get(key);
    if (!geometry) {
      geometry = buildShell(body.body.geometry, body.boneNames, garment);
      this.shells.set(key, geometry);
    }
    return geometry;
  }

  /** A hair style, with the beard merged in when asked, cut once and shared. */
  hair(id: PersonStyle["hair"], beard: boolean): LoadedHair | null {
    const base = this.assets.hairs.get(id);
    if (!base) return null;
    const extra = beard ? this.assets.hairs.get("Hair_Beard") : undefined;
    if (!extra) return base;
    const key = `${id}+beard`;
    let merged = this.hairs.get(key);
    if (!merged) {
      const geometry = mergeGeometries(
        [base.geometry, extra.geometry].map((g) => g.clone()),
        false,
      );
      if (!geometry) return base;
      merged = { ...base, geometry };
      this.hairs.set(key, merged);
    }
    return merged;
  }

  dispose(): void {
    for (const g of Object.values(this.geo)) g.dispose();
    for (const g of this.shells.values()) g.dispose();
    for (const h of this.hairs.values()) h.geometry.dispose();
    this.hairs.clear();
    this.shells.clear();
    this.glow.dispose();
    this.eyes.dispose();
    this.lens.dispose();
    this.food.dispose();
    this.cup.dispose();
    this.phone.dispose();
  }
}

/** Two round lenses, a bridge and two arms, as one geometry in the figure's frame (metres). */
function glassesGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const r = 0.026;
  for (const side of [-1, 1]) {
    parts.push(
      new TorusGeometry(r, 0.0032, 6, 20).translate(side * 0.036, 0, 0),
    );
    parts.push(
      new CylinderGeometry(0.0025, 0.0025, 0.1, 5)
        .rotateX(Math.PI / 2)
        .translate(side * 0.066, 0, -0.05),
    );
  }
  parts.push(
    new CylinderGeometry(0.0025, 0.0025, 0.018, 5)
      .rotateZ(Math.PI / 2)
      .translate(0, 0.006, 0),
  );
  const flat = parts.map((g) => {
    const out = g.index ? g.toNonIndexed() : g;
    if (out !== g) g.dispose();
    return out;
  });
  const merged = mergeGeometries(flat, false);
  for (const g of flat) g.dispose();
  if (!merged) throw new Error("Could not merge the glasses");
  return merged;
}

type Layered = Record<JointKey, [number, number, number]>;

const zeroJoints = (): Layered => ({
  spine: [0, 0, 0],
  chest: [0, 0, 0],
  neck: [0, 0, 0],
  head: [0, 0, 0],
  armL: [0, 0, 0],
  armR: [0, 0, 0],
  foreL: [0, 0, 0],
  foreR: [0, 0, 0],
  handL: [0, 0, 0],
  handR: [0, 0, 0],
});

type Dressed = {
  figure: Group;
  mixer: AnimationMixer;
  skeleton: Skeleton;
  bones: Partial<Record<JointKey, Bone>>;
  /** What the clip last wrote to each posed bone, before the pose turned it. */
  base: Partial<Record<JointKey, Quaternion>>;
  /** The arm that holds the phone at rest (first frame of the idle clip): what it blends to, so the gait does not swing it. */
  rest: Partial<Record<JointKey, Quaternion>>;
  head: Bone | null;
  actions: Map<ClipId, AnimationAction>;
  materials: Material[];
  /** Geometries that belong to this person alone. */
  geometries: BufferGeometry[];
  meshes: SkinnedMesh[];
  extras: Object3D[];
  scale: number;
};

const q1 = new Quaternion();
const q2 = new Quaternion();
const q3 = new Quaternion();
const e3 = new Vector3();
const e4 = new Vector3();
const e5 = new Vector3();
const euler = new Euler(0, 0, 0, "XYZ");

export class PersonRig {
  readonly root = new Group();
  /** Where the glyph plate and the speech bubble hang: over the head, follows it. */
  readonly anchors = { head: new Object3D() };
  readonly pickMesh: Mesh;
  /** Spot the person rests at; the engine sets it from the desk (and 028 from the stations). */
  readonly home = new Vector3();
  /** Where the person is heading; defaults to `home`. Ignored while `steered` (spec 028). */
  readonly target = new Vector3();
  /** The motion system sets `root.position` itself (spec 028), so the rig does not ease to `target`. */
  steered = false;
  /** Direction the body faces while steered (radians, `atan2(dx, dz)`). */
  heading = 0;
  /** The person is walking now. */
  moving = false;
  /** A gesture acted out while standing still (spec 034); `none` leaves the pose to the state. */
  gesture: Gesture = "none";
  /** 0 to 1: a brief static highlight on the aura (reduced motion, spec 034). */
  emphasis = 0;
  /** `prefers-reduced-motion`: static poses, no pulse and no entrance animation. */
  reduced = false;
  /** 1 at the desk, 0 away from it: scales what hangs at the desk (hit volume, name plate, ring). */
  deskFactor = 1;
  /**
   * Whether the person sits where it stands (spec 037): `auto` sits at the desk and
   * stands elsewhere; the routine sets `sit` on a chair of the kitchen.
   */
  posture: "auto" | "sit" | "stand" = "auto";
  /** What the idle routine has the person doing (spec 037); `none` leaves the pose to the state. */
  activity: "none" | ActivityPoseId = "none";
  /** What is in the right hand: a bite of food or a cup (spec 037). */
  holding: "none" | "food" | "cup" = "none";
  /**
   * The clock a game pose reads (spec 038): the shared time of the match, so the two
   * players and the ball stay in step; `null` outside a game (the pose reads its own time).
   */
  playClock: number | null = null;
  /** The phone is in hand, looking at it while walking to the desk (spec 039); set by the motion system. */
  phone = false;

  model: RobotModel;
  private readonly lift = new Group();
  private readonly standIn = new Group();
  private readonly aura: Mesh;
  private readonly heldFood: Mesh;
  private readonly heldCup: Mesh;
  private readonly heldPhone: PhoneProp;
  private phoneBlend = 0;
  private readonly auraMat: MeshBasicMaterial;
  private readonly standInMats: MeshStandardMaterial[] = [];
  private dressed: Dressed | null = null;
  private readonly current = zeroJoints();
  private clip: ClipId | null = null;
  private seatBlend = 1;
  private playBlend = 0;
  private age = 0;
  private leaving = false;
  private skipFrame = false;
  private lastX = 0;
  private lastZ = 0;
  private speed = 0;
  private readonly seed = Math.random() * 100;
  /** Called once the exit animation ends, so the engine can drop the rig. */
  onGone: (() => void) | null = null;

  constructor(
    model: RobotModel,
    private readonly kit: PersonKit,
  ) {
    this.model = model;
    const { geo } = kit;
    this.auraMat = new MeshBasicMaterial({
      map: kit.glow,
      color: model.appearance.color,
      transparent: true,
      opacity: 0.4,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.root.add(this.lift);
    this.aura = new Mesh(geo.aura, this.auraMat);
    this.aura.rotation.x = -Math.PI / 2;
    this.aura.position.y = 0.025;
    this.aura.scale.set(1.5, 1.5, 1);
    this.root.add(this.aura);
    this.heldFood = new Mesh(geo.bun, kit.food);
    this.heldCup = new Mesh(geo.cup, kit.cup);
    for (const item of [this.heldFood, this.heldCup]) {
      item.visible = false;
      item.castShadow = false;
      this.root.add(item);
    }

    this.buildStandIn();
    this.lift.add(this.standIn);
    this.heldPhone = new PhoneProp(kit.phone);
    this.lift.add(this.heldPhone.group);

    this.anchors.head.position.set(0, 2.2, 0);
    this.root.add(this.anchors.head);

    // Invisible hit volume: the person, the desk and the chair
    this.pickMesh = new Mesh(
      geo.pick,
      new MeshBasicMaterial({ visible: false }),
    );
    this.pickMesh.position.set(0, 1.1, 1.2);
    this.pickMesh.userData.robotId = model.id;
    this.root.add(this.pickMesh);

    this.root.scale.setScalar(0.001);
    this.apply(model);
    this.tryDress();
  }

  /**
   * Sound asleep and at rest (spec 035, 037): a deactivated agent at its desk, or an idle
   * one napping there. The "Zzz" shows only then, never while walking to the chair.
   */
  get isAsleep(): boolean {
    const sleeping =
      this.model.appearance.pose === "sleep" || this.activity === "nap";
    return sleeping && !this.leaving && !this.moving && this.deskFactor > 0.6;
  }

  /** The person is the loaded model (not the stand-in). */
  get isDressed(): boolean {
    return this.dressed !== null;
  }

  /** Switches to a new name/state/look; the pose eases over in `update`. */
  apply(model: RobotModel): void {
    const lookChanged = model.person.key !== this.model.person.key;
    this.model = model;
    this.auraMat.color.setHex(model.appearance.color);
    this.paintStandIn();
    if (lookChanged && this.dressed) {
      this.undress();
      this.tryDress();
    }
  }

  /**
   * World position of a hand (spec 038: what a player holds, and the ball, follow it).
   * `false` while the stand-in figure is shown, which has no hands.
   */
  handWorld(side: "L" | "R", out: Vector3): boolean {
    const hand = this.dressed?.bones[side === "L" ? "handL" : "handR"];
    if (!hand) return false;
    hand.getWorldPosition(out);
    return true;
  }

  /** World position of the head anchor, for labels, bubbles and lines. */
  headWorld(out: Vector3): Vector3 {
    return this.anchors.head.getWorldPosition(out);
  }

  despawn(): void {
    this.leaving = true;
  }

  /** The person was told to leave and is on its exit animation. */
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

    // Ease to the target, unless the motion system walks the person itself (028)
    if (!this.steered) {
      const to = this.target;
      this.root.position.x = damp(this.root.position.x, to.x, 6, dt);
      this.root.position.z = damp(this.root.position.z, to.z, 6, dt);
    }
    const dx = this.root.position.x - this.lastX;
    const dz = this.root.position.z - this.lastZ;
    this.lastX = this.root.position.x;
    this.lastZ = this.root.position.z;
    if (dt > 0) this.speed = damp(this.speed, Math.hypot(dx, dz) / dt, 10, dt);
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
    // Eased, and never faster than a person turns on the spot (a whole turn on sitting down was a whip).
    const eased = turn * (1 - Math.exp(-6 * dt));
    const cap = MAX_TURN * dt;
    this.lift.rotation.y += Math.max(-cap, Math.min(cap, eased));

    if (!this.dressed) this.tryDress();
    const pulse = this.model.appearance.active
      ? this.reduced
        ? 0.75
        : 0.5 + 0.5 * Math.sin(time * 4 + this.seed)
      : 0.35;
    const asleep =
      this.model.appearance.pose === "sleep" || this.activity === "nap";
    this.auraMat.opacity = Math.min(
      1,
      (asleep ? 0.12 : 0.22 + pulse * 0.3) + this.emphasis * 0.5,
    );

    if (this.dressed) this.animate(this.dressed, dt, time);
    else this.animateStandIn(time);
  }

  dispose(): void {
    this.undress();
    for (const m of this.standInMats) m.dispose();
    this.auraMat.dispose();
    (this.pickMesh.material as MeshBasicMaterial).dispose();
  }

  // ---- stand-in -------------------------------------------------------------

  private buildStandIn(): void {
    const { geo } = this.kit;
    const shirt = new MeshStandardMaterial({ roughness: 0.8 });
    const skin = new MeshStandardMaterial({ roughness: 0.7 });
    this.standInMats.push(shirt, skin);
    const body = new Mesh(geo.torso, shirt);
    body.position.y = 1.0;
    body.castShadow = true;
    const head = new Mesh(geo.head, skin);
    head.position.y = 1.6;
    head.castShadow = true;
    this.standIn.add(body, head);
    this.standIn.userData.head = head;
  }

  private paintStandIn(): void {
    const p = this.model.person;
    const [shirt, skin] = this.standInMats;
    shirt?.color.setHex(p.top.color);
    skin?.color.setHex(p.skin.tint);
  }

  private animateStandIn(time: number): void {
    const bob = this.reduced ? 0 : Math.sin(time * 2 + this.seed) * 0.02;
    this.standIn.position.y = bob;
    this.anchors.head.position.set(0, 2.2, 0);
  }

  // ---- the person -----------------------------------------------------------

  private tryDress(): void {
    const assets = this.kit.assets;
    if (this.dressed || !assets.ready) return;
    const body = assets.bodies.get(this.model.person.gender);
    if (!body) return;
    this.dressed = this.dress(body, this.model.person);
    this.standIn.visible = false;
    this.lift.add(this.dressed.figure);
    this.clip = null;
  }

  private undress(): void {
    const d = this.dressed;
    if (!d) return;
    d.mixer.stopAllAction();
    d.mixer.uncacheRoot(d.figure);
    d.figure.removeFromParent();
    d.skeleton.dispose();
    for (const m of d.materials) m.dispose();
    for (const g of d.geometries) g.dispose();
    this.dressed = null;
    this.standIn.visible = true;
  }

  private dress(source: LoadedBody, p: PersonStyle): Dressed {
    const { assets } = this.kit;
    const figure = cloneSkinned(source.scene) as Group;
    const materials: Material[] = [];
    const meshes: SkinnedMesh[] = [];
    const own = <M extends Material>(m: M): M => {
      materials.push(m);
      return m;
    };
    let body: SkinnedMesh | null = null;
    let eyes: SkinnedMesh | null = null;
    let brows: SkinnedMesh | null = null;
    figure.traverse((o) => {
      const mesh = o as SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const name = (
        Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
      )?.name;
      if (name?.startsWith("MI_Superhero")) body = mesh;
      else if (name === "MI_Eyes") eyes = mesh;
      else if (name?.startsWith("MI_Hair")) brows = mesh;
    });
    const bodyMesh = body as SkinnedMesh | null;
    if (!bodyMesh) throw new Error("The cloned body has no body mesh");
    const skeleton = bodyMesh.skeleton;
    const byName = new Map(skeleton.bones.map((b) => [b.name, b] as const));
    const shadows = this.kit.detail === 2;
    const cast = (m: SkinnedMesh) => {
      m.castShadow = shadows;
      m.frustumCulled = false;
      meshes.push(m);
    };

    const skinMap = assets.skin(p.gender, p.skin.map);
    bodyMesh.material = own(
      new MeshStandardMaterial({
        map: skinMap,
        color: new Color(p.skin.tint),
        roughness: 0.68,
      }),
    );
    cast(bodyMesh);
    const eyeMesh = eyes as SkinnedMesh | null;
    if (eyeMesh && this.kit.detail === 1) eyeMesh.visible = false;
    else if (eyeMesh) {
      this.kit.eyes.map = assets.eyeMap();
      this.kit.eyes.needsUpdate = true;
      eyeMesh.material = this.kit.eyes;
      cast(eyeMesh);
    }
    const hairColor = new Color(p.hairColor);
    const browMesh = brows as SkinnedMesh | null;
    if (browMesh && this.kit.detail === 1) browMesh.visible = false;
    else if (browMesh) {
      browMesh.material = own(
        new MeshStandardMaterial({
          map: assets.browMap(p.gender),
          color: hairColor.clone().multiplyScalar(1.4),
          roughness: 0.8,
          side: DoubleSide,
        }),
      );
      cast(browMesh);
    }

    // The clothes are one mesh: the garments merged, each painted with its own colour.
    const parts: { geometry: BufferGeometry; color: number }[] = [];
    const garment = (kind: Garment, color: number) => {
      const geometry = this.kit.shell(p.gender, kind);
      if (geometry) parts.push({ geometry, color });
    };
    garment(p.top.kind === "short" ? "top-short" : "top-long", p.top.color);
    garment(
      p.bottom.kind === "long" ? "pants-long" : "pants-shorts",
      p.bottom.color,
    );
    if (this.kit.detail === 2) {
      garment("shoes", p.shoes);
      if (p.jacket)
        garment(
          p.jacket.kind === "open" ? "jacket-open" : "jacket-closed",
          p.jacket.color,
        );
    }
    const clothes = parts.length > 0 ? mergeShells(parts) : null;
    if (clothes) {
      const mesh = new SkinnedMesh(
        clothes,
        own(new MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })),
      );
      mesh.bind(skeleton, bodyMesh.bindMatrix);
      cast(mesh);
      figure.add(mesh);
    }

    // Hair and beard are one mesh rigged to the same bones by name.
    const hair = this.kit.hair(p.hair, p.beard);
    if (hair) {
      const bones = hair.boneNames
        .map((n) => byName.get(n))
        .filter((b): b is Bone => b !== undefined);
      if (bones.length === hair.boneNames.length) {
        const mesh = new SkinnedMesh(
          hair.geometry,
          own(
            new MeshStandardMaterial({
              map: assets.hairMap(p.hair),
              color: hairColor.clone().multiplyScalar(1.5),
              roughness: 0.75,
              side: DoubleSide,
            }),
          ),
        );
        mesh.bind(new Skeleton(bones, hair.boneInverses), hair.bindMatrix);
        cast(mesh);
        figure.add(mesh);
      }
    }

    // Glasses ride on the head bone, placed from where the eyes are in the bind pose.
    const extras: Object3D[] = [];
    const headBone = byName.get(JOINT_BONES.head) ?? null;
    if (p.glasses && headBone && eyeMesh) {
      figure.updateMatrixWorld(true);
      const eyeBox = source.eyeBox;
      const centre = eyeBox.getCenter(new Vector3());
      const frame = new Group();
      const glasses = new Mesh(this.kit.geo.glasses, this.kit.lens);
      glasses.castShadow = false;
      frame.add(glasses);
      headBone.getWorldQuaternion(q1).invert();
      frame.quaternion.copy(q1);
      const world = new Vector3(centre.x, centre.y, eyeBox.max.z + 0.004);
      frame.position.copy(headBone.worldToLocal(world));
      headBone.add(frame);
      extras.push(frame);
    }

    // The person's size: the style's height around the average adult.
    const scale = (HEIGHT_M[p.gender] * p.height) / source.height;
    figure.scale.setScalar(scale);

    const mixer = new AnimationMixer(figure);
    const actions = new Map<ClipId, AnimationAction>();
    for (const id of Object.keys(CLIP_NAMES) as ClipId[]) {
      const clip = assets.clips.get(CLIP_NAMES[id]);
      if (!clip) continue;
      const action = mixer.clipAction(clip);
      action.setLoop(LoopRepeat, Infinity);
      actions.set(id, action);
    }

    const bones: Partial<Record<JointKey, Bone>> = {};
    for (const key of JOINT_ORDER) {
      const bone = byName.get(JOINT_BONES[key]);
      if (bone) bones[key] = bone;
    }
    const rest: Partial<Record<JointKey, Quaternion>> = {};
    for (const key of PHONE_ARM) {
      const quaternion = new Quaternion();
      if (
        clipRest(
          assets.clips.get(CLIP_NAMES.idle),
          JOINT_BONES[key],
          quaternion,
        )
      )
        rest[key] = quaternion;
    }
    return {
      figure,
      mixer,
      skeleton,
      bones,
      base: {},
      rest,
      head: headBone,
      actions,
      materials,
      geometries: clothes ? [clothes] : [],
      meshes,
      extras,
      scale,
    };
  }

  private animate(d: Dressed, dt: number, time: number): void {
    const a = this.model.appearance;
    const moving = this.moving && !this.reduced;
    const sits =
      this.posture === "sit" ||
      (this.posture === "auto" && this.deskFactor > 0.6);
    const phoning = this.phone && this.gesture === "none";
    const seated = !moving && sits && !phoning;
    const { clip, speed } = moving
      ? gaitFor(this.speed / d.scale)
      : this.gesture !== "none"
        ? gestureClip(this.gesture)
        : phoning
          ? { clip: "idle" as const, speed: 1 }
          : clipFor(this.poseKey(), { seated });
    this.playClip(d, clip, speed);

    // The pelvis sits further back, and lower, in the sitting clips: move the
    // figure so it ends up over the chair seat.
    this.seatBlend = damp(this.seatBlend, seated ? 1 : 0, SEAT_EASE, dt);
    const sb = this.seatBlend;
    d.figure.position.set(
      0,
      SEAT_LIFT * sb,
      (STAND_SHIFT + (SEAT_SHIFT - STAND_SHIFT) * sb) * d.scale,
    );

    // Low quality animates every other frame: on the skipped one nothing is touched, so the
    // bones keep the pose of the last frame (resetting them here and returning made the limbs
    // flicker between the layered and the bare clip pose at half the frame rate).
    if (!this.reduced && this.kit.detail === 1) {
      this.skipFrame = !this.skipFrame;
      if (this.skipFrame) return;
      dt *= 2;
    }

    // The mixer only writes a track again when its value changes, so give it back
    // the clip's own rotations before the pose turned them (else they pile up).
    for (const key of JOINT_ORDER) {
      const saved = d.base[key];
      if (saved) d.bones[key]?.quaternion.copy(saved);
    }

    // With reduced motion the clock stands still: every pose is a held frame.
    if (this.reduced) {
      d.mixer.update(0);
    } else {
      d.mixer.update(dt);
    }

    const own = this.reduced ? this.seed : time + this.seed;
    this.layer(d, dt, this.playClock ?? own, moving);
    this.placeHeld(d, moving);
    this.placePhone(d, dt);

    // The anchor follows the head, above it.
    if (d.head) {
      d.head.getWorldPosition(e3);
      this.root.worldToLocal(e3);
      this.anchors.head.position.set(e3.x, e3.y + 0.5, e3.z);
    }
  }

  /** The pose now: what the routine has the person doing, else the one of the state. */
  private poseKey() {
    return this.activity !== "none"
      ? this.activity
      : this.model.appearance.pose;
  }

  /** Puts what the person holds in its right hand, upright (a hand turned to the mouth does not tip it). */
  private placeHeld(d: Dressed, moving: boolean): void {
    const hold = moving ? "none" : this.holding;
    this.heldFood.visible = hold === "food";
    this.heldCup.visible = hold === "cup";
    const item = hold === "food" ? this.heldFood : this.heldCup;
    const hand = d.bones.handR;
    if (hold === "none" || !hand) {
      this.heldFood.visible = this.heldCup.visible = false;
      return;
    }
    hand.getWorldPosition(e3);
    this.root.worldToLocal(e3);
    item.position.set(e3.x, e3.y + (hold === "cup" ? 0.05 : 0.025), e3.z);
  }

  /** Puts the phone in the right hand, screen to the face; it comes out and goes away smoothly. */
  private placePhone(d: Dressed, dt: number): void {
    const on = this.phone && this.gesture === "none" && !this.reduced;
    const hand = d.bones.handR;
    const elbow = d.bones.foreR;
    if (!hand || !elbow || !d.head) {
      this.heldPhone.hide();
      return;
    }
    hand.getWorldPosition(e3);
    elbow.getWorldPosition(e5);
    d.head.getWorldPosition(e4);
    this.heldPhone.place(this.lift, on, e3, e5, e4, dt);
  }

  private playClip(d: Dressed, id: ClipId, speed: number): void {
    const next = d.actions.get(id);
    if (!next) return;
    next.setEffectiveTimeScale(speed);
    if (this.clip === id) return;
    const previous = this.clip ? d.actions.get(this.clip) : undefined;
    this.clip = id;
    next.reset().setEffectiveWeight(1);
    if (this.reduced || !previous) {
      previous?.stop();
      next.play();
      // A held frame at a point of the clip that differs per person.
      if (this.reduced) next.time = 0;
    } else {
      next.play().crossFadeFrom(previous, FADE, false);
    }
  }

  /** Eases the bone rotations of the pose and applies them over the clip. */
  private layer(d: Dressed, dt: number, t: number, moving: boolean): void {
    const phoning = this.phone && this.gesture === "none" && !this.reduced;
    this.phoneBlend = damp(this.phoneBlend, phoning ? 1 : 0, PHONE_EASE, dt);
    const want = phoning
      ? phoneJoints(t)
      : moving
        ? ({} as Partial<Record<JointKey, Euler3>>)
        : this.gesture !== "none"
          ? gestureJoints(this.gesture, t)
          : poseSpecOf(this.poseKey()).joints(t);
    const rate = phoning || this.phoneBlend > 0.01 ? PHONE_EASE : POSE_EASE;
    this.lift.updateWorldMatrix(true, false);
    this.lift.getWorldQuaternion(q1); // the figure's own frame
    // Inside a game the pose follows the shared clock more tightly, after a slow blend in from the last pose.
    this.playBlend = damp(
      this.playBlend,
      this.playClock === null ? 0 : 1,
      0.8,
      dt,
    );
    const ease = rate + (PLAY_EASE - POSE_EASE) * this.playBlend;
    for (const key of JOINT_ORDER) {
      const cur = this.current[key];
      const goal = want[key] ?? [0, 0, 0];
      for (let i = 0; i < 3; i++)
        cur[i] = damp(cur[i] as number, goal[i] as number, ease, dt);
      const bone = d.bones[key];
      if (!bone) continue;
      (d.base[key] ??= new Quaternion()).copy(bone.quaternion);
      // The arm with the phone holds still while the legs walk: it leaves the swing of the clip.
      const rest = d.rest[key];
      if (rest && this.phoneBlend > 0.001)
        bone.quaternion.slerp(rest, this.phoneBlend);
      if (Math.abs(cur[0]) + Math.abs(cur[1]) + Math.abs(cur[2]) < 0.002)
        continue;
      // q' = P^-1 F D F^-1 P q: turn the bone about the figure's axes, whatever its own are.
      bone.parent?.getWorldQuaternion(q2);
      q3.setFromEuler(euler.set(cur[0], cur[1], cur[2], "XYZ"));
      const delta = q3.premultiply(q1).multiply(q1.clone().invert());
      bone.quaternion
        .premultiply(q2)
        .premultiply(delta)
        .premultiply(q2.clone().invert());
    }
  }
}
