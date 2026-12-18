import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  Vector3,
  type AnimationClip,
  type BufferGeometry,
  type Quaternion,
} from "three";
import type { JointDeltas, JointKey } from "./person-poses";

/**
 * The phone of spec 039, built in code (no file to download): a thin dark slab with
 * a lit screen, and the pose of someone walking while looking at it. There is no
 * clip for using a phone, so the pose is the walk of the pack with the right arm
 * held up (the arm bones are taken from the idle clip, not from the walk, so the
 * phone does not swing with the steps) and a few slow rotations on top: the head
 * tilted to the screen, the thumb scrolling and a glance up now and then.
 */

/** The bones of the arm that holds the phone. */
export const PHONE_ARM: readonly JointKey[] = ["armR", "foreR", "handR"];

/** Fraction of the way the arm gets to the phone pose per second (slower than the other poses: a person takes the phone out unhurriedly). */
export const PHONE_EASE = 2.4;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};

/**
 * A glance up from the screen, 0 on the screen and 1 looking ahead: every 10 s,
 * 0.9 s up, 1.1 s ahead and 0.9 s back, a function of the time alone.
 */
export function glanceUp(t: number): number {
  const u = ((((t / 10) % 1) + 1) % 1) * 10;
  return smooth((u - 6) / 0.9) - smooth((u - 8) / 0.9);
}

const s = Math.sin;

/** The bone rotations of someone looking at a phone held at the chest (figure frame, on top of the arm of the idle clip). */
export function phoneJoints(t: number): JointDeltas {
  const up = glanceUp(t);
  return {
    chest: [0.05, 0, 0],
    neck: [0.18 - 0.16 * up, 0, 0],
    head: [0.3 - 0.28 * up, s(t * 0.3) * 0.05, 0],
    armR: [-0.3, 0, -0.05],
    foreR: [-1.45, 0, 0],
    // The thumb scrolls: a slow swing of the wrist, ~0.4 Hz.
    handR: [-0.12 + s(t * 2.4) * 0.06, s(t * 1.2) * 0.04, 0],
  };
}

/** Where the quaternion of a bone is at the first frame of a clip (its resting rotation), if the clip animates it. */
export function clipRest(
  clip: AnimationClip | undefined,
  bone: string,
  out: Quaternion,
): boolean {
  const track = clip?.tracks.find((t) => t.name === `${bone}.quaternion`);
  if (!track || track.values.length < 4) return false;
  const v = track.values;
  out.set(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0, v[3] ?? 1);
  return true;
}

/** Shared geometry and materials of the phone: one set per engine, like the rest of `PersonKit`. */
export class PhoneParts {
  readonly body: BufferGeometry = new BoxGeometry(0.078, 0.158, 0.011);
  readonly glass: BufferGeometry = new PlaneGeometry(0.069, 0.146);
  readonly shell = new MeshStandardMaterial({
    color: 0x20232a,
    roughness: 0.4,
    metalness: 0.5,
  });
  readonly screen = new MeshBasicMaterial({ color: 0x9cc9ff });

  dispose(): void {
    this.body.dispose();
    this.glass.dispose();
    this.shell.dispose();
    this.screen.dispose();
  }
}

const SHOW_RATE = 8;
/** How far ahead of the wrist the middle of the phone sits (scene units). */
const PALM_REACH = 0.07;
const along = new Vector3();
const spot = new Vector3();

/**
 * The phone in the right hand. It hangs from the figure's group (not from the
 * root), so it turns with the body on the frames low quality does not animate.
 * It is placed at the hand and turned to face the head, so the screen is always
 * towards the eyes and the slab never needs the axes of the hand bone.
 */
export class PhoneProp {
  readonly group = new Group();
  /** 0 hidden to 1 in hand: it comes out of, and goes back into, the pocket. */
  private shown = 0;

  constructor(parts: PhoneParts) {
    const body = new Mesh(parts.body, parts.shell);
    const screen = new Mesh(parts.glass, parts.screen);
    screen.position.z = 0.0058;
    for (const m of [body, screen]) m.castShadow = false;
    this.group.add(body, screen);
    this.group.visible = false;
    this.group.scale.setScalar(0.001);
  }

  /**
   * `hand`, `elbow` and `head` are world positions; `parent` is the group the phone hangs from. The
   * phone eases in while `on` and out when it is not, and stays hidden once gone.
   */
  place(
    parent: Group,
    on: boolean,
    hand: Vector3,
    elbow: Vector3,
    head: Vector3,
    dt: number,
  ): void {
    const goal = on ? 1 : 0;
    this.shown += (goal - this.shown) * (1 - Math.exp(-SHOW_RATE * dt));
    if (!on && this.shown < 0.02) this.shown = 0;
    const visible = this.shown > 0.02;
    this.group.visible = visible;
    if (!visible) return;
    this.group.scale.setScalar(Math.max(0.001, this.shown));
    // The slab rests on the palm, a little ahead of the wrist along the forearm.
    along.copy(hand).sub(elbow);
    if (along.lengthSq() > 1e-8) along.normalize().multiplyScalar(PALM_REACH);
    spot.copy(hand).add(along);
    this.group.position.copy(parent.worldToLocal(spot));
    this.group.lookAt(head);
  }

  /** Hides it at once (the person was rebuilt or the office reset). */
  hide(): void {
    this.shown = 0;
    this.group.visible = false;
  }
}
