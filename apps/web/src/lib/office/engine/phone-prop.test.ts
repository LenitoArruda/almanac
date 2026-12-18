import {
  AnimationClip,
  Group,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from "three";
import { describe, expect, it } from "vitest";
import {
  PHONE_ARM,
  PhoneParts,
  PhoneProp,
  clipRest,
  glanceUp,
  phoneJoints,
} from "./phone-prop";
import type { JointKey } from "./person-poses";

describe("the pose of someone looking at a phone (CA9)", () => {
  it("looks down at the screen and glances up now and then", () => {
    expect(glanceUp(0)).toBeCloseTo(0, 5);
    expect(glanceUp(7.4)).toBeGreaterThan(0.99);
    expect(glanceUp(9.9)).toBeCloseTo(0, 1);
    const down = phoneJoints(0);
    const up = phoneJoints(7.4);
    expect(down.head?.[0]).toBeGreaterThan(0.2);
    expect(up.head?.[0] ?? 0).toBeLessThan((down.head?.[0] ?? 0) - 0.2);
    // The forearm is bent up to the chest.
    expect(down.foreR?.[0]).toBeLessThan(-1);
  });

  it("moves at a human pace: no joint turns faster than 0.6 rad/s, whatever the frame rate", () => {
    const step = 0.01;
    for (let t = 0; t < 120; t += step) {
      const a = phoneJoints(t);
      const b = phoneJoints(t + step);
      for (const key of Object.keys(a) as JointKey[]) {
        const from = a[key] ?? [0, 0, 0];
        const to = b[key] ?? [0, 0, 0];
        for (let i = 0; i < 3; i += 1) {
          const rate = Math.abs((to[i] ?? 0) - (from[i] ?? 0)) / step;
          expect(rate, `${key}[${i}] at ${t}`).toBeLessThan(0.6);
        }
      }
    }
  });

  it("holds the phone with the right arm only", () => {
    expect(PHONE_ARM).toEqual(["armR", "foreR", "handR"]);
    const joints = phoneJoints(3);
    expect(joints.armL).toBeUndefined();
    expect(joints.foreL).toBeUndefined();
  });
});

describe("the phone object", () => {
  it("comes out of the pocket smoothly, stays at the hand and goes away", () => {
    const parts = new PhoneParts();
    const prop = new PhoneProp(parts);
    const parent = new Group();
    parent.updateMatrixWorld(true);
    parent.add(prop.group);
    const hand = new Vector3(0.3, 1.3, 0.3);
    const elbow = new Vector3(0.3, 1.1, 0.05);
    const head = new Vector3(0, 1.75, 0.1);
    expect(prop.group.visible).toBe(false);
    prop.place(parent, true, hand, elbow, head, 0.033);
    expect(prop.group.visible).toBe(true);
    expect(prop.group.scale.x).toBeLessThan(0.5);
    for (let i = 0; i < 30; i += 1)
      prop.place(parent, true, hand, elbow, head, 0.033);
    expect(prop.group.scale.x).toBeCloseTo(1, 1);
    // A little ahead of the wrist, along the forearm.
    const to = prop.group.position.clone().sub(hand);
    expect(to.length()).toBeCloseTo(0.07, 3);
    expect(to.z).toBeGreaterThan(0);
    // The screen faces the head.
    const normal = new Vector3(0, 0, 1).applyQuaternion(prop.group.quaternion);
    const toHead = head.clone().sub(prop.group.position).normalize();
    expect(normal.dot(toHead)).toBeGreaterThan(0.99);
    for (let i = 0; i < 60; i += 1)
      prop.place(parent, false, hand, elbow, head, 0.033);
    expect(prop.group.visible).toBe(false);
    parts.dispose();
  });
});

describe("the resting rotation of the arm", () => {
  it("reads the first frame of the clip for a bone, and says so when the clip does not animate it", () => {
    const clip = new AnimationClip("idle", 1, [
      new QuaternionKeyframeTrack(
        "upperarm_r.quaternion",
        [0, 1],
        [0, 0, 0.7071068, 0.7071068, 0, 0, 0, 1],
      ),
    ]);
    const out = new Quaternion();
    expect(clipRest(clip, "upperarm_r", out)).toBe(true);
    expect(out.z).toBeCloseTo(0.7071, 3);
    expect(clipRest(clip, "lowerarm_r", out)).toBe(false);
    expect(clipRest(undefined, "upperarm_r", out)).toBe(false);
  });
});
