import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { buildLayout } from "../layout";
import { CameraRig } from "./camera-rig";

/**
 * The whole office stays in view when the scene opens (spec 036, CA1): the rooms
 * at the front are the nearest to the tilted camera, so they are the first to be
 * clipped when the office gets deeper.
 */
describe("camera framing", () => {
  const sizes = [
    [1024, 700],
    [1440, 700],
    [800, 900],
  ] as const;

  for (const [width, height] of sizes) {
    it(`keeps all four corners of the floor and the back wall on screen at ${width}x${height}, for 1 to 30 agents`, () => {
      const rig = new CameraRig(document.createElement("div"));
      rig.resize(width, height);
      for (let agents = 1; agents <= 30; agents += 1) {
        const layout = buildLayout(agents);
        rig.setLayout(layout, true);
        rig.update(0.016);
        const { minX, maxX, minZ, maxZ } = layout.bounds;
        const corners: [number, number, number][] = [
          [minX, 0, minZ],
          [maxX, 0, minZ],
          [minX, 0, maxZ],
          [maxX, 0, maxZ],
          [minX, 4, minZ],
          [maxX, 4, minZ],
        ];
        for (const [x, y, z] of corners) {
          const p = new Vector3(x, y, z).project(rig.camera);
          expect(
            Math.abs(p.x),
            `${agents} agents, x of ${x},${y},${z}`,
          ).toBeLessThanOrEqual(1);
          expect(
            Math.abs(p.y),
            `${agents} agents, y of ${x},${y},${z}`,
          ).toBeLessThanOrEqual(1);
        }
      }
    });
  }
});
