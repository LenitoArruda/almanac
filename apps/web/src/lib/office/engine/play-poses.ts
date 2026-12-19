import type { ClipId, JointDeltas, PoseSpec } from "./person-poses";
import {
  CONSOLE_PERIOD,
  FOOSBALL_PERIOD,
  PINGPONG_PERIOD,
  POOL_PERIOD,
} from "../play";

/**
 * The poses of the games (spec 038). Like the other poses of the people they are
 * a base clip plus small bone rotations, and they are a function of the time
 * alone: the time is the shared clock of the match (`playClock`), so the two
 * players and the ball read the same instant and nothing depends on the frame
 * rate. Every stroke is a smooth ease between rests at a human pace; there is no
 * constant shaking (the quick things are a few hundredths of a radian).
 */
export type PlayPoseId = "pingpong" | "foosball" | "pool" | "console";

const s = Math.sin;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};
const wrap = (t: number, period: number) => ((t % period) + period) % period;
/** 0 below `a`, 1 above `b`, a smooth ease between. */
const ease = (t: number, a: number, b: number) => smooth((t - a) / (b - a));

// ---- ping-pong ---------------------------------------------------------------

/** Seconds, around the moment the paddle meets the ball (0), inside one `PINGPONG_PERIOD`. */
export const RALLY = {
  backFrom: -1.1,
  backTo: -0.45,
  hit: 0,
  followTo: 0.4,
  readyAt: 1.1,
} as const;

/**
 * The stroke of one hit as a number: 0 in the ready stance, -1 with the paddle
 * drawn back, +1 at the contact, a little more in the follow-through. `t` is the
 * time in seconds; the hit is at `t = 0` modulo the period.
 */
export function rallyStroke(t: number): number {
  const tau =
    wrap(t + PINGPONG_PERIOD / 2, PINGPONG_PERIOD) - PINGPONG_PERIOD / 2;
  if (tau < RALLY.backTo) return -ease(tau, RALLY.backFrom, RALLY.backTo);
  if (tau < RALLY.hit) return -1 + 2 * ease(tau, RALLY.backTo, RALLY.hit);
  if (tau < RALLY.followTo)
    return 1 + 0.25 * ease(tau, RALLY.hit, RALLY.followTo);
  return 1.25 * (1 - ease(tau, RALLY.followTo, RALLY.readyAt));
}

const PINGPONG: PoseSpec = {
  seated: "sit",
  standing: "idle",
  speed: 0.5,
  joints: (t) => {
    const g = rallyStroke(t);
    return {
      spine: [0.12, 0.08 * g, 0],
      chest: [0.1, 0.1 * g, 0],
      head: [0.05, -0.1 * g, 0],
      armL: [-0.25, 0, 0.35 - 0.05 * g],
      foreL: [-0.55, 0, 0],
      armR: [-0.75 - 0.15 * g, 0, -0.3 + 0.14 * g],
      foreR: [-1.0 + 0.22 * g, 0, 0],
      handR: [0, 0.2 * g, 0],
    };
  },
};

// ---- foosball ----------------------------------------------------------------

/** Both hands on the rods: they slide in and out in turn and roll a little to kick. */
const FOOSBALL: PoseSpec = {
  seated: "sit",
  standing: "idle",
  speed: 0.5,
  joints: (t) => {
    const w = (2 * Math.PI) / FOOSBALL_PERIOD;
    const slideL = s(w * t);
    const slideR = s(w * t + 2.1);
    // A kick: the wrist rolls forward and back once in a while, easing in and out.
    const kickL = s(w * 1.7 * t + 0.4);
    const kickR = s(w * 1.7 * t + 2.6);
    return {
      spine: [0.2, 0, 0],
      chest: [0.14, 0, 0],
      head: [0.22 + s(w * 0.5 * t) * 0.03, s(w * 0.7 * t) * 0.14, 0],
      armL: [-0.85 + 0.17 * slideL, 0, 0.12],
      foreL: [-0.65 - 0.14 * slideL, 0, 0],
      armR: [-0.85 + 0.17 * slideR, 0, -0.12],
      foreR: [-0.65 - 0.14 * slideR, 0, 0],
      handL: [0.34 * kickL, 0, 0],
      handR: [0.34 * kickR, 0, 0],
    };
  },
};

// ---- pool ------------------------------------------------------------------------

/**
 * Seconds inside one turn (half of `POOL_PERIOD`): lean over the table, three
 * slow practice strokes, the shot, the cue held still, then stand up again.
 */
export const TURN = {
  leanFrom: 0,
  leanTo: 2,
  practiceFrom: 2,
  practiceEvery: 1.2,
  practices: 3,
  shotFrom: 6.3,
  shotTo: 6.8,
  holdTo: 7.6,
  standTo: 9,
} as const;

export const POOL_TURN = POOL_PERIOD / 2;

/** How bent over the table the player is, 0 (standing) to 1 (aiming), at second `u` of a turn. */
export function poolLean(u: number): number {
  if (u < 0 || u >= POOL_TURN) return 0;
  return (
    ease(u, TURN.leanFrom, TURN.leanTo) - ease(u, TURN.holdTo, TURN.standTo)
  );
}

/** The cue hand: -1 drawn back, 0 at rest, +1 pushed forward through the ball; `u` is the second of the turn. */
export function poolStroke(u: number): number {
  if (u < TURN.practiceFrom || u >= TURN.holdTo) return 0;
  const practiceEnd = TURN.practiceFrom + TURN.practiceEvery * TURN.practices;
  if (u < practiceEnd) {
    // A slow back-and-forth, the forward leg shorter than the draw back.
    const k = (u - TURN.practiceFrom) / TURN.practiceEvery;
    return -0.55 * s(Math.PI * (k % 1)) * 0.9;
  }
  if (u < TURN.shotFrom) return -ease(u, practiceEnd, TURN.shotFrom) * 0.9;
  if (u < TURN.shotTo) return -0.9 + 1.9 * ease(u, TURN.shotFrom, TURN.shotTo);
  return 1 - ease(u, TURN.shotTo, TURN.holdTo) * 1;
}

/** The second of its turn a clock reads: the pose of the first half of the period is the player's turn. */
export const turnSecond = (t: number) => wrap(t, POOL_PERIOD);

const POOL: PoseSpec = {
  seated: "sit",
  standing: "idle",
  speed: 0.5,
  joints: (t) => {
    const u = turnSecond(t);
    const lean = poolLean(u);
    const stroke = poolStroke(u);
    const idle: JointDeltas = {
      head: [0.04, s(t * 0.3) * 0.2, 0],
      armL: [-0.1, 0, 0.12],
      armR: [-0.1, 0, -0.12],
    };
    return {
      ...idle,
      spine: [0.5 * lean, 0, 0],
      chest: [0.4 * lean, 0, 0],
      neck: [-0.2 * lean, 0, 0],
      head: [0.04 - 0.3 * lean, s(t * 0.3) * 0.2 * (1 - lean), 0],
      // Left hand bridges on the cloth, right hand holds the end of the cue.
      armL: [-0.1 - 1.0 * lean, 0, 0.12 - 0.04 * lean],
      foreL: [-0.2 * lean, 0, 0],
      armR: [-0.1 - 0.35 * lean + 0.08 * stroke, 0, -0.12 - 0.05 * lean],
      foreR: [-1.25 * lean - 0.3 * stroke * lean, 0, 0],
    };
  },
};

// ---- video game ----------------------------------------------------------------------

/** Sitting on the sofa with a pad in both hands, looking at the screen; thumbs and body move a little. */
const CONSOLE: PoseSpec = {
  seated: "sit",
  standing: "idle",
  speed: 0.5,
  joints: (t) => {
    const w = (2 * Math.PI) / CONSOLE_PERIOD;
    // Now and then the player leans in (a tense moment) and sits back.
    const lean =
      ease(wrap(t, CONSOLE_PERIOD), 3, 4.5) -
      ease(wrap(t, CONSOLE_PERIOD), 6.5, 8.5);
    return {
      spine: [0.04 + 0.1 * lean, 0, 0],
      chest: [0.05 + 0.06 * lean, 0, 0],
      head: [0.02 + 0.06 * lean, s(w * 1.6 * t) * 0.04, s(w * t) * 0.03],
      armL: [-0.45, 0, -0.14],
      foreL: [-0.95, 0, 0],
      armR: [-0.45, 0, 0.14],
      foreR: [-0.95, 0, 0],
      handL: [s(w * 3 * t) * 0.05, 0, 0],
      handR: [s(w * 2.4 * t + 1) * 0.05, 0, 0],
    };
  },
};

export const PLAY_POSES: Record<PlayPoseId, PoseSpec> = {
  pingpong: PINGPONG,
  foosball: FOOSBALL,
  pool: POOL,
  console: CONSOLE,
};

/** The clip the base of each game uses; the console is played sitting. */
export const PLAY_CLIP: Record<PlayPoseId, ClipId> = {
  pingpong: "idle",
  foosball: "idle",
  pool: "idle",
  console: "sit",
};
