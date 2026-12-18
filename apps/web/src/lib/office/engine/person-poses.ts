import type { PoseId } from "../appearance";
import { PLAY_POSES, type PlayPoseId } from "./play-poses";

/**
 * How a person acts out each state (spec 030, CA3). The pack has no typing or
 * sleeping clip, so every pose is a base clip (sitting, standing, walking) plus
 * small rotations of a few bones, given in the figure's own frame:
 * x pitches (positive nods or leans forward, negative lifts an arm forward),
 * y turns towards the figure's left, z rolls (an arm's z swings it outwards on
 * the left and inwards on the right, so the right arm mirrors the left).
 */

export type JointKey =
  | "spine"
  | "chest"
  | "neck"
  | "head"
  | "armL"
  | "armR"
  | "foreL"
  | "foreR"
  | "handL"
  | "handR";

export type Euler3 = readonly [number, number, number];
export type JointDeltas = Partial<Record<JointKey, Euler3>>;

/** Which bone each joint turns. */
export const JOINT_BONES: Record<JointKey, string> = {
  spine: "spine_02",
  chest: "spine_03",
  neck: "neck_01",
  head: "Head",
  armL: "upperarm_l",
  armR: "upperarm_r",
  foreL: "lowerarm_l",
  foreR: "lowerarm_r",
  handL: "hand_l",
  handR: "hand_r",
};

/** Top-down, so a parent is already turned when its child is. */
export const JOINT_ORDER: readonly JointKey[] = [
  "spine",
  "chest",
  "neck",
  "head",
  "armL",
  "foreL",
  "handL",
  "armR",
  "foreR",
  "handR",
];

export type ClipId =
  | "idle"
  | "idleTalk"
  | "walk"
  | "jog"
  | "sit"
  | "sitTalk"
  | "interact"
  | "dance";

/** Clip names inside `people-clips.glb`. */
export const CLIP_NAMES: Record<ClipId, string> = {
  idle: "Idle_Loop",
  idleTalk: "Idle_Talking_Loop",
  walk: "Walk_Loop",
  jog: "Jog_Fwd_Loop",
  sit: "Sitting_Idle_Loop",
  sitTalk: "Sitting_Talking_Loop",
  interact: "Interact",
  dance: "Dance_Loop",
};

export type PoseSpec = {
  /** The clip while sitting at the desk and while standing at a station. */
  seated: ClipId;
  standing: ClipId;
  /** Playback speed of the base clip. */
  speed: number;
  /** The bone rotations at time `t` (seconds). */
  joints: (t: number) => JointDeltas;
};

const s = Math.sin;

/** Finger taps of one hand: ~1 Hz, small, in bursts that come and go. */
const typingTap = (t: number, phase: number): number => {
  const burst = Math.max(0, s(t * 0.55 + phase * 1.3));
  return s(t * 6 + phase) * 0.06 * Math.min(1, burst * 2);
};

/** Both arms the same way, mirrored: `side` is the outward swing. */
const arms = (
  raise: number,
  bend: number,
  out = 0,
  raiseR = raise,
  bendR = bend,
  outR = out,
): JointDeltas => ({
  armL: [raise, 0, out],
  foreL: [bend, 0, 0],
  armR: [raiseR, 0, -outR],
  foreR: [bendR, 0, 0],
});

export const POSES: Record<PoseId, PoseSpec> = {
  idle: {
    seated: "sit",
    standing: "idle",
    speed: 1,
    joints: (t) => ({ head: [s(t * 0.4) * 0.03, s(t * 0.5) * 0.12, 0] }),
  },
  // Head on the chest, shoulders rolled forward, arms resting on the thighs.
  sleep: {
    seated: "sit",
    standing: "idle",
    speed: 0.25,
    joints: (t) => ({
      spine: [0.22 + s(t * 1.1) * 0.012, 0, 0],
      chest: [0.2, 0, 0],
      neck: [0.4, 0, 0.1],
      head: [0.45, 0, 0.1],
    }),
  },
  // Just got a task: sits up and looks around, still a little groggy.
  wake: {
    seated: "sit",
    standing: "idle",
    speed: 1,
    joints: (t) => ({
      head: [s(t * 1.2) * 0.1, s(t * 0.8) * 0.3, 0],
      chest: [-0.06, 0, 0],
    }),
  },
  // Chin on the right hand, weight forward.
  plan: {
    seated: "sit",
    standing: "idle",
    speed: 1,
    joints: (t) => ({
      head: [0.1, 0.2, 0.18],
      chest: [0.08, 0, 0],
      ...arms(-0.2, -0.3, 0.05, -1.0, -2.0, 0),
      handR: [s(t * 3) * 0.05, 0, 0],
    }),
  },
  // Waiting for an approval: one hand up.
  wave: {
    seated: "sitTalk",
    standing: "idleTalk",
    speed: 0.5,
    joints: (t) => ({
      head: [0, 0.1 + s(t * 0.6) * 0.08, 0.08],
      armR: [-0.35, 0, -1.3],
      foreR: [0, 0, -1.2 + s(t * 1.2) * 0.18],
    }),
  },
  // Refused: shakes the head, arms folded back.
  reject: {
    seated: "sit",
    standing: "idle",
    speed: 1,
    joints: (t) => ({
      head: [0.08, s(t * 1.8) * 0.3, 0],
      chest: [0.05, 0, 0],
      ...arms(-0.3, -0.5, 0),
    }),
  },
  // Perceiving: looks left and right.
  scan: {
    seated: "sit",
    standing: "idle",
    speed: 1,
    joints: (t) => ({
      head: [0, s(t * 0.7) * 0.7, 0],
      neck: [0, s(t * 0.7) * 0.2, 0],
      chest: [0, s(t * 0.7) * 0.08, 0],
    }),
  },
  // Reasoning: hand at the chin, head tilted.
  think: {
    seated: "sit",
    standing: "idle",
    speed: 1,
    joints: (t) => ({
      head: [-0.05 + s(t * 0.9) * 0.04, -0.25, -0.2],
      ...arms(-0.25, -0.3, 0.05, -1.1, -2.2, 0),
    }),
  },
  // Typing: forearms forward over the keys, fingers moving.
  type: {
    seated: "sit",
    standing: "interact",
    speed: 1,
    joints: (t) => ({
      head: [0.14, 0, 0],
      chest: [0.1, 0, 0],
      armL: [-0.45, 0, 0.1],
      armR: [-0.45, 0, -0.1],
      // Slow drift of the forearms, and short bursts of small finger taps with
      // pauses in between (an envelope), not a constant fast shake.
      foreL: [-0.35 + s(t * 1.3) * 0.03 + s(t * 0.5 + 2) * 0.02, 0, 0],
      foreR: [-0.35 + s(t * 1.1 + 1) * 0.03 + s(t * 0.6) * 0.02, 0, 0],
      handL: [typingTap(t, 0), 0, 0],
      handR: [typingTap(t, 1.9), 0, 0],
    }),
  },
  // Observing: leans in to read.
  lean: {
    seated: "sit",
    standing: "idle",
    speed: 1,
    joints: () => ({
      spine: [0.2, 0, 0],
      chest: [0.14, 0, 0],
      head: [0.1, 0, 0],
      ...arms(-0.45, -0.7, 0.05),
    }),
  },
  // Iterating: talks with the hands, rocking.
  sway: {
    seated: "sitTalk",
    standing: "idleTalk",
    speed: 0.5,
    joints: (t) => ({
      head: [0, s(t * 2 + 1) * 0.22, s(t * 2) * 0.1],
      chest: [0, 0, s(t * 2) * 0.04],
    }),
  },
  // Achieved: both arms up and a little bounce.
  cheer: {
    seated: "sitTalk",
    standing: "dance",
    speed: 0.6,
    joints: (t) => ({
      head: [-0.2, s(t * 1.0) * 0.08, 0],
      chest: [-0.12, 0, 0],
      armL: [-2.6 + s(t * 1.2) * 0.1, 0, 0.55],
      armR: [-2.6 - s(t * 1.2 + 0.6) * 0.1, 0, -0.55],
      foreL: [-0.25, 0, 0],
      foreR: [-0.25, 0, 0],
    }),
  },
  // Exhausted: shoulders and head drop, arms hang.
  slump: {
    seated: "sit",
    standing: "idle",
    speed: 0.5,
    joints: (t) => ({
      spine: [0.28, 0, 0],
      chest: [0.2, 0, 0],
      neck: [0.3, 0, 0],
      head: [0.35 + s(t * 0.9) * 0.03, 0, 0],
      ...arms(0.15, 0.1, 0.12),
    }),
  },
  // Failed: head in the hands, trembling.
  tremble: {
    seated: "sit",
    standing: "idle",
    speed: 1,
    joints: (t) => ({
      head: [0.3 + s(t * 2.4) * 0.025, s(t * 1.7) * 0.03, 0],
      chest: [0.1 + s(t * 2.1) * 0.012, 0, 0],
      armL: [-1.3, 0, 0.1],
      armR: [-1.3, 0, -0.1],
      foreL: [-2.5, 0, 0],
      foreR: [-2.5, 0, 0],
    }),
  },
  // Blocked: arms crossed on the chest, stern.
  cross: {
    seated: "sit",
    standing: "idle",
    speed: 1,
    joints: (t) => ({
      head: [0.02, s(t * 0.8) * 0.1, 0],
      armL: [-0.5, 0, -0.5],
      armR: [-0.5, 0, 0.5],
      foreL: [-1.9, 0, 0],
      foreR: [-1.9, 0, 0],
    }),
  },
};

/** A pose of the idle routine (spec 037), on top of the ones of the states. */
export type ActivityPoseId = "nap" | "eat" | "sip" | PlayPoseId;
export type PoseKey = PoseId | ActivityPoseId;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};

/**
 * One round of a hand that goes to the mouth and comes back: 0 at rest, 1 at the
 * mouth, as a function of the time alone (so the speed never depends on the frame
 * rate). Each leg is a smooth ease, and the hand rests in between, like a person
 * eating without hurry. Fractions are of `period`.
 */
export type MouthCycle = {
  period: number;
  riseFrom: number;
  riseTo: number;
  fallFrom: number;
  fallTo: number;
};

/** A bite every 9 s: 2.2 s up, 1.8 s at the mouth, 2.2 s down, the rest at the plate. */
export const EAT_CYCLE: MouthCycle = {
  period: 9,
  riseFrom: 0.3,
  riseTo: 0.545,
  fallFrom: 0.745,
  fallTo: 0.99,
};

/** A sip every 10 s: 2.1 s up, 1.6 s with the cup at the lips, 2.1 s down. */
export const SIP_CYCLE: MouthCycle = {
  period: 10,
  riseFrom: 0.35,
  riseTo: 0.56,
  fallFrom: 0.72,
  fallTo: 0.93,
};

export function handToMouth(t: number, cycle: MouthCycle): number {
  const u = (((t / cycle.period) % 1) + 1) % 1;
  return (
    smooth((u - cycle.riseFrom) / (cycle.riseTo - cycle.riseFrom)) -
    smooth((u - cycle.fallFrom) / (cycle.fallTo - cycle.fallFrom))
  );
}

/**
 * Eating seated at the table (spec 037): leaning a little over the plate, the
 * left hand resting, the right forearm going slowly up to the mouth and back.
 */
const EAT: PoseSpec = {
  seated: "sit",
  standing: "idle",
  speed: 0.6,
  joints: (t) => {
    const lift = handToMouth(t, EAT_CYCLE);
    return {
      spine: [0.05, 0, 0],
      chest: [0.08, 0, 0],
      head: [
        0.14 - 0.1 * lift + s(t * 2.2) * 0.012 * lift,
        s(t * 0.35) * 0.05,
        0,
      ],
      armL: [-0.4, 0, 0.1],
      foreL: [-0.55, 0, 0],
      armR: [-0.45 - 0.55 * lift, 0, -(0.1 - 0.1 * lift)],
      foreR: [-0.6 - 1.5 * lift + s(t * 0.7) * 0.02 * (1 - lift), 0, 0],
    };
  },
};

/** Drinking standing at the counter: the cup at the chest, slowly up to the lips with the head tipped back. */
const SIP: PoseSpec = {
  seated: "sit",
  standing: "idle",
  speed: 0.6,
  joints: (t) => {
    const lift = handToMouth(t, SIP_CYCLE);
    return {
      head: [0.02 - 0.16 * lift, s(t * 0.3) * 0.08 * (1 - lift), 0],
      armL: [-0.15, 0, 0.12],
      foreL: [-0.25, 0, 0],
      armR: [-0.4 - 0.55 * lift, 0, -0.12],
      foreR: [-1.0 - 1.1 * lift, 0, 0],
    };
  },
};

/** The poses of the routine: napping is the sleeping pose of the states, at the desk. */
export const ACTIVITY_POSES: Record<ActivityPoseId, PoseSpec> = {
  nap: POSES.sleep,
  eat: EAT,
  sip: SIP,
  // The games of the game room (spec 038).
  ...PLAY_POSES,
};

export const poseSpecOf = (pose: PoseKey): PoseSpec =>
  pose in ACTIVITY_POSES
    ? ACTIVITY_POSES[pose as ActivityPoseId]
    : POSES[pose as PoseId];

/** The clip a pose plays where the person is, when standing still. */
export function clipFor(
  pose: PoseKey,
  place: { seated: boolean },
): { clip: ClipId; speed: number } {
  const spec = poseSpecOf(pose);
  return {
    clip: place.seated ? spec.seated : spec.standing,
    speed: spec.speed,
  };
}

/** Ground speed (metres per second) each locomotion clip was authored for. */
const CLIP_PACE: Record<"walk" | "jog", number> = { walk: 1.25, jog: 2.6 };
/** Above this pace (metres per second) the person jogs instead of walking. */
const JOG_FROM = 2.4;
const MAX_SPEED = 2;
const MIN_SPEED = 0.4;

/**
 * The gait for a ground speed in metres per second of the person's own size: the
 * clip is played faster or slower so the feet keep up with the ground (CA4).
 */
export function gaitFor(pace: number): { clip: "walk" | "jog"; speed: number } {
  const clip = pace >= JOG_FROM ? "jog" : "walk";
  const speed = Math.min(
    MAX_SPEED,
    Math.max(MIN_SPEED, pace / CLIP_PACE[clip]),
  );
  return { clip, speed };
}
