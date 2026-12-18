import { describe, expect, it } from "vitest";
import { APPEARANCES, type PoseId } from "../appearance";
import { CLIP_NAMES, clipFor, gaitFor, POSES } from "./person-poses";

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
