import type { Object3D, Texture } from "three";

/**
 * The quiet life of the office (spec 031): plants and curtains that sway a
 * little and screens whose content slowly scrolls. One system updates all of it
 * from the frame loop, and with `prefers-reduced-motion` everything goes back to
 * its rest pose and stays there (CA8). Nothing here is tied to an agent's state,
 * so it never competes with what the agents are doing.
 */
export type Swayer = {
  object: Object3D;
  /** Offsets the cycle so neighbours do not move in step. */
  phase: number;
  /** Peak angle in radians. */
  amp: number;
};

export type AmbientTargets = {
  plants: Swayer[];
  curtains: Swayer[];
  /** Screen content textures, shared by many screens. */
  screens: Texture[];
};

export const emptyTargets = (): AmbientTargets => ({
  plants: [],
  curtains: [],
  screens: [],
});

export class AmbientSystem {
  private targets: AmbientTargets = emptyTargets();
  private rest = true;

  setTargets(targets: AmbientTargets): void {
    this.targets = targets;
    this.rest = false;
  }

  /** Moves everything one frame, or holds the rest pose when motion is reduced. */
  update(time: number, reduced: boolean): void {
    if (reduced) {
      if (!this.rest) this.settle();
      return;
    }
    this.rest = false;
    for (const { object, phase, amp } of this.targets.plants) {
      object.rotation.z = Math.sin(time * 0.9 + phase) * amp;
      object.rotation.x = Math.cos(time * 0.7 + phase * 1.3) * amp * 0.6;
    }
    for (const { object, phase, amp } of this.targets.curtains) {
      object.rotation.z = Math.sin(time * 0.5 + phase) * amp;
    }
    for (const [i, texture] of this.targets.screens.entries()) {
      texture.offset.y = (time * (0.012 + i * 0.003)) % 1;
    }
  }

  private settle(): void {
    this.rest = true;
    for (const { object } of [
      ...this.targets.plants,
      ...this.targets.curtains,
    ]) {
      object.rotation.x = 0;
      object.rotation.z = 0;
    }
    for (const texture of this.targets.screens) texture.offset.y = 0;
  }
}
