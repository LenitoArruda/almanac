import type { ClipId, JointDeltas } from "./person-poses";

/**
 * The two gestures of a chain trip (spec 034), acted out standing still. The
 * hand-over is the pack's "Interact" clip as it is; the refusal has no clip of
 * its own, so it is composed: the idle clip plus a raised palm and a head shake.
 */
export type Gesture = "none" | "hand-over" | "refuse";

const s = Math.sin;

export function gestureClip(gesture: Exclude<Gesture, "none">): {
  clip: ClipId;
  speed: number;
} {
  return gesture === "hand-over"
    ? { clip: "interact", speed: 1 }
    : { clip: "idle", speed: 1 };
}

/** Bone rotations over the clip at time `t` (seconds), in the figure's own frame. */
export function gestureJoints(
  gesture: Exclude<Gesture, "none">,
  t: number,
): JointDeltas {
  if (gesture === "hand-over") {
    return { head: [0.08, 0, 0], chest: [0.05, 0, 0] };
  }
  return {
    head: [0, s(t * 9) * 0.42, 0],
    armR: [-1.25, 0, -0.35],
    foreR: [-1.1, 0, 0],
    handR: [0, s(t * 9) * 0.35, 0],
    chest: [-0.04, 0, 0],
  };
}
