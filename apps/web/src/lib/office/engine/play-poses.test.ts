import { describe, expect, it } from "vitest";
import { PINGPONG_PERIOD, POOL_PERIOD } from "../play";
import {
  ACTIVITY_POSES,
  CLIP_NAMES,
  clipFor,
  type JointKey,
  type PoseSpec,
} from "./person-poses";
import {
  PLAY_POSES,
  POOL_TURN,
  TURN,
  poolLean,
  poolStroke,
  rallyStroke,
  turnSecond,
} from "./play-poses";

/** Largest angular rate (rad/s) of every joint of a pose, sampled finely over `seconds` of the clock. */
function peakRates(spec: PoseSpec, seconds: number): Record<string, number> {
  const dt = 0.01;
  const peaks: Record<string, number> = {};
  let before = spec.joints(0);
  for (let t = dt; t < seconds; t += dt) {
    const now = spec.joints(t);
    for (const key of new Set([...Object.keys(before), ...Object.keys(now)])) {
      const a = before[key as JointKey] ?? [0, 0, 0];
      const b = now[key as JointKey] ?? [0, 0, 0];
      const rate =
        Math.max(
          Math.abs(b[0] - a[0]),
          Math.abs(b[1] - a[1]),
          Math.abs(b[2] - a[2]),
        ) / dt;
      peaks[key] = Math.max(peaks[key] ?? 0, rate);
    }
    before = now;
  }
  return peaks;
}

/** The hand: the arm turns about 0.3 m from the joint and the forearm about 0.28 m (as in the poses of spec 037). */
const handSpeed = (r: Record<string, number>) =>
  0.3 * Math.max(r.armL ?? 0, r.armR ?? 0) +
  0.28 * Math.max(r.foreL ?? 0, r.foreR ?? 0);

describe("poses of the games (spec 038, CA4)", () => {
  it("has a pose with real clips for each game, registered with the routine poses", () => {
    for (const id of ["pingpong", "foosball", "pool", "console"] as const) {
      expect(ACTIVITY_POSES[id]).toBe(PLAY_POSES[id]);
      expect(CLIP_NAMES[PLAY_POSES[id].seated]).toBeTruthy();
      expect(CLIP_NAMES[PLAY_POSES[id].standing]).toBeTruthy();
    }
    // The video game is played sitting down on the sofa; the others stand at the table.
    expect(clipFor("console", { seated: true }).clip).toBe("sit");
    expect(clipFor("pingpong", { seated: false }).clip).toBe("idle");
  });

  it("moves every bone at a human pace, whatever the frame rate", () => {
    const bound: Record<string, { joint: number; hand: number }> = {
      // A rally: the paddle goes back slowly and forward in under half a second, still under 1 m/s at the hand.
      pingpong: { joint: 1.6, hand: 1 },
      foosball: { joint: 0.6, hand: 0.4 },
      // (the hand figure adds the peaks of different moments: an upper bound, 0.35 m/s measured in the scene)
      pool: { joint: 1.8, hand: 0.9 },
      console: { joint: 0.15, hand: 0.1 },
    };
    for (const [id, limit] of Object.entries(bound)) {
      const rates = peakRates(
        PLAY_POSES[id as keyof typeof PLAY_POSES],
        POOL_PERIOD * 2,
      );
      for (const [joint, rate] of Object.entries(rates)) {
        expect(rate, `${id} ${joint}`).toBeLessThan(limit.joint);
      }
      expect(handSpeed(rates), `${id} hand m/s`).toBeLessThan(limit.hand);
    }
  });

  it("hits the ball once per half rally, drawn back before and following through after", () => {
    expect(rallyStroke(0)).toBeCloseTo(1);
    expect(rallyStroke(PINGPONG_PERIOD)).toBeCloseTo(1);
    expect(rallyStroke(-0.45)).toBeCloseTo(-1);
    expect(rallyStroke(0.4)).toBeCloseTo(1.25);
    expect(rallyStroke(PINGPONG_PERIOD / 2)).toBeCloseTo(0, 1);
    // Smooth: no jump between two samples a hundredth of a second apart.
    for (let t = 0; t < PINGPONG_PERIOD * 2; t += 0.01) {
      expect(Math.abs(rallyStroke(t + 0.01) - rallyStroke(t))).toBeLessThan(
        0.1,
      );
    }
  });

  it("takes turns at the pool table: leans in, strokes three times, shoots, stands up, then the other plays", () => {
    expect(POOL_TURN).toBe(POOL_PERIOD / 2);
    expect(poolLean(0)).toBeCloseTo(0);
    expect(poolLean(TURN.leanTo)).toBeCloseTo(1);
    expect(poolLean(TURN.holdTo - 0.01)).toBeCloseTo(1, 1);
    expect(poolLean(POOL_TURN - 0.01)).toBeCloseTo(0, 1);
    expect(poolLean(POOL_TURN + 1)).toBe(0);
    // The shot is the longest, fastest push of the turn and it ends ahead of the rest position.
    expect(poolStroke(TURN.shotFrom)).toBeLessThan(-0.8);
    expect(poolStroke(TURN.shotTo)).toBeGreaterThan(0.9);
    expect(poolStroke(TURN.practiceFrom - 0.1)).toBe(0);
    // The first half of the period is a turn, the second a rest: a second player reads half a period later.
    expect(poolLean(turnSecond(4))).toBeGreaterThan(0.9);
    expect(poolLean(turnSecond(POOL_TURN + 4))).toBe(0);
    expect(poolLean(turnSecond(POOL_TURN + 4 + POOL_TURN))).toBeGreaterThan(
      0.9,
    );
  });
});
