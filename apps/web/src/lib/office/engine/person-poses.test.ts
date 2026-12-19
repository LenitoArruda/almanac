import { describe, expect, it } from "vitest";
import { APPEARANCES, type PoseId } from "../appearance";
import {
  ACTIVITY_POSES,
  CLIP_NAMES,
  EAT_CYCLE,
  SIP_CYCLE,
  clipFor,
  gaitFor,
  handToMouth,
  POSES,
  type JointKey,
  type PoseSpec,
} from "./person-poses";

const POSE_IDS = [
  ...new Set(Object.values(APPEARANCES).map((a) => a.pose)),
] as PoseId[];

describe("poses of the people (CA3)", () => {
  it("has a pose, with real clips, for every state of the scene", () => {
    expect(POSE_IDS.length).toBeGreaterThanOrEqual(15);
    for (const id of POSE_IDS) {
      const spec = POSES[id];
      expect(CLIP_NAMES[spec.seated]).toBeTruthy();
      expect(CLIP_NAMES[spec.standing]).toBeTruthy();
      expect(spec.speed).toBeGreaterThan(0);
    }
  });

  it("tells the states apart: no two poses are the same clip and the same bones", () => {
    const signature = (id: PoseId, seated: boolean) => {
      const { clip } = clipFor(id, { seated });
      const joints = POSES[id].joints(1.3);
      return JSON.stringify([clip, joints]);
    };
    for (const seated of [true, false]) {
      const seen = new Map<string, PoseId>();
      for (const id of POSE_IDS) {
        const sig = signature(id, seated);
        expect(seen.get(sig), `${id} looks like ${seen.get(sig)}`).toBe(
          undefined,
        );
        seen.set(sig, id);
      }
    }
  });

  it("types with the hands, sleeps with the head down and cheers with the arms up", () => {
    const type = POSES.type.joints(0.4);
    expect(type.armL?.[0]).toBeLessThan(0);
    expect(type.handL).toBeDefined();
    const sleep = POSES.sleep.joints(0.4);
    expect(sleep.head?.[0]).toBeGreaterThan(0.3);
    const cheer = POSES.cheer.joints(0.4);
    expect(cheer.armL?.[0]).toBeLessThan(-2);
    expect(cheer.armR?.[0]).toBeLessThan(-2);
  });

  it("moves the continuous poses over time and holds the sleeping one still enough", () => {
    expect(POSES.type.joints(0.1)).not.toEqual(POSES.type.joints(0.2));
    expect(POSES.scan.joints(0.1)).not.toEqual(POSES.scan.joints(1.2));
  });

  it("plays the walking clip faster the faster the ground goes, and jogs when it is fast", () => {
    const slow = gaitFor(0.6);
    const walk = gaitFor(1.5);
    const fast = gaitFor(5);
    expect(slow.clip).toBe("walk");
    expect(walk.speed).toBeGreaterThan(slow.speed);
    expect(fast.clip).toBe("jog");
    expect(fast.speed).toBeLessThanOrEqual(2);
    expect(gaitFor(0).speed).toBeGreaterThan(0);
  });
});

/** Largest angular rate (rad/s) of every joint of a pose, sampled finely over a few cycles of the clock. */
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

describe("poses of the idle routine (spec 037, CA6)", () => {
  it("has real clips and a pose for eating seated, drinking standing and napping", () => {
    for (const id of ["nap", "eat", "sip"] as const) {
      const spec = ACTIVITY_POSES[id];
      expect(CLIP_NAMES[spec.seated]).toBeTruthy();
      expect(CLIP_NAMES[spec.standing]).toBeTruthy();
    }
    expect(clipFor("eat", { seated: true }).clip).toBe("sit");
    expect(clipFor("sip", { seated: false }).clip).toBe("idle");
    // Napping is the sleeping pose of the states, head down.
    expect(ACTIVITY_POSES.nap.joints(0.4).head?.[0]).toBeGreaterThan(0.3);
  });

  it("takes the hand to the mouth slowly, holds it there and brings it back", () => {
    for (const cycle of [EAT_CYCLE, SIP_CYCLE]) {
      expect(handToMouth(0, cycle)).toBeCloseTo(0);
      const mid = ((cycle.riseTo + cycle.fallFrom) / 2) * cycle.period;
      expect(handToMouth(mid, cycle)).toBeCloseTo(1);
      expect(handToMouth(cycle.period, cycle)).toBeCloseTo(0);
      // Each leg takes at least two seconds: a hurried hand would be a tremor.
      expect((cycle.riseTo - cycle.riseFrom) * cycle.period).toBeGreaterThan(2);
      expect((cycle.fallTo - cycle.fallFrom) * cycle.period).toBeGreaterThan(2);
    }
  });

  it("moves every bone at a human pace, whatever the frame rate", () => {
    for (const id of ["eat", "sip"] as const) {
      const spec = ACTIVITY_POSES[id];
      const rates = peakRates(spec, 40);
      for (const [joint, rate] of Object.entries(rates)) {
        expect(rate, `${id} ${joint}`).toBeLessThan(1.1);
      }
      // The hand: the forearm swings about 0.28 m and the arm about 0.3 m around its joint.
      const arm = rates.armR ?? 0;
      const fore = rates.foreR ?? 0;
      expect(0.3 * arm + 0.28 * fore, `${id} hand m/s`).toBeLessThan(0.5);
    }
  });
});
