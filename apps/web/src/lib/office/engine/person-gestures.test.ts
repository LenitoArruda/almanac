import { describe, expect, it } from "vitest";
import { gestureClip, gestureJoints } from "./person-gestures";
import { CLIP_NAMES, JOINT_ORDER } from "./person-poses";

describe("trip gestures (spec 034)", () => {
  it("the hand-over plays the pack's Interact clip", () => {
    const { clip } = gestureClip("hand-over");
    expect(CLIP_NAMES[clip]).toBe("Interact");
  });

  it("the refusal is composed: idle plus a raised palm and a head shake", () => {
    expect(gestureClip("refuse").clip).toBe("idle");
    const a = gestureJoints("refuse", 0.05);
    const b = gestureJoints("refuse", 0.25);
    expect(a.armR?.[0]).toBeLessThan(-1);
    expect(a.head?.[1]).not.toBe(b.head?.[1]);
    for (const key of Object.keys(a)) expect(JOINT_ORDER).toContain(key);
  });
});
