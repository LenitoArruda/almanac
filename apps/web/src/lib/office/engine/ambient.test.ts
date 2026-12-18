import { Object3D, Texture } from "three";
import { describe, expect, it } from "vitest";
import { AmbientSystem } from "./ambient";

function setup() {
  const plant = new Object3D();
  const curtain = new Object3D();
  const screen = new Texture();
  const system = new AmbientSystem();
  system.setTargets({
    plants: [{ object: plant, phase: 0.4, amp: 0.05 }],
    curtains: [{ object: curtain, phase: 1, amp: 0.03 }],
    screens: [screen],
  });
  return { plant, curtain, screen, system };
}

describe("ambient life (CA8)", () => {
  it("sways the plants and curtains and scrolls the screens", () => {
    const { plant, curtain, screen, system } = setup();
    system.update(3, false);
    expect(plant.rotation.z).not.toBe(0);
    expect(curtain.rotation.z).not.toBe(0);
    expect(screen.offset.y).toBeGreaterThan(0);
  });

  it("stays still with reduced motion, whatever the time", () => {
    const { plant, curtain, screen, system } = setup();
    for (const t of [0, 1.3, 7.9, 120]) {
      system.update(t, true);
      expect(plant.rotation.z).toBe(0);
      expect(plant.rotation.x).toBe(0);
      expect(curtain.rotation.z).toBe(0);
      expect(screen.offset.y).toBe(0);
    }
  });

  it("goes back to the rest pose when motion becomes reduced", () => {
    const { plant, screen, system } = setup();
    system.update(5, false);
    expect(plant.rotation.z).not.toBe(0);
    system.update(6, true);
    expect(plant.rotation.z).toBe(0);
    expect(screen.offset.y).toBe(0);
    system.update(9, true);
    expect(plant.rotation.z).toBe(0);
  });
});
