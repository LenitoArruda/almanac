import { describe, expect, it } from "vitest";
import contract from "./__fixtures__/layout-contract.json";
import { buildLayout } from "./layout";

/**
 * The stations and the corridors of spec 028 are a contract that 034 and 035
 * build on. `__fixtures__/layout-contract.json` was captured from the layout
 * before spec 031 and holds the desks, the tools station, the manager desk and
 * the bounds for 1 to 30 agents; the rest area may only add to it (CA2).
 */
type Frozen = {
  capacity: number;
  cols: number;
  rows: number;
  stations: unknown;
  service: { tools: unknown; manager: unknown; laneZ: number };
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
};

describe("station contract of spec 028 (CA2)", () => {
  for (let n = 1; n <= 30; n += 1) {
    it(`keeps the desks and the service strip identical for ${n} agent${n === 1 ? "" : "s"}`, () => {
      const frozen = (contract as unknown as Record<string, Frozen>)[n];
      expect(frozen).toBeDefined();
      if (!frozen) return;
      const layout = buildLayout(n);
      expect(layout.capacity).toBe(frozen.capacity);
      expect(layout.cols).toBe(frozen.cols);
      expect(layout.rows).toBe(frozen.rows);
      expect(JSON.parse(JSON.stringify(layout.stations))).toEqual(
        frozen.stations,
      );
      expect(JSON.parse(JSON.stringify(layout.service.tools))).toEqual(
        frozen.service.tools,
      );
      expect(JSON.parse(JSON.stringify(layout.service.manager))).toEqual(
        frozen.service.manager,
      );
      expect(layout.service.laneZ).toBe(frozen.service.laneZ);
      expect(layout.bounds.minX).toBe(frozen.bounds.minX);
      expect(layout.bounds.maxX).toBe(frozen.bounds.maxX);
      expect(layout.bounds.minZ).toBe(frozen.bounds.minZ);
      // Only the front edge grows, to hold the rest area.
      expect(layout.bounds.maxZ).toBeGreaterThan(frozen.bounds.maxZ);
    });
  }
});
