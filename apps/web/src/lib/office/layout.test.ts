import { describe, expect, it } from "vitest";
import { assignDesks, buildLayout, desksNeeded, gridFor } from "./layout";

describe("buildLayout", () => {
  it("has at least four desks, even for an empty office", () => {
    expect(buildLayout(0).capacity).toBe(4);
    expect(buildLayout(1).stations).toHaveLength(4);
  });

  it("grows in steps and always seats everyone (up to 30 and beyond)", () => {
    for (const n of [1, 5, 10, 17, 30, 31, 45]) {
      const layout = buildLayout(n);
      expect(layout.capacity).toBeGreaterThanOrEqual(n);
      expect(layout.stations).toHaveLength(layout.capacity);
      expect(layout.cols * layout.rows).toBeGreaterThanOrEqual(layout.capacity);
    }
    expect(gridFor(30)).toEqual({ capacity: 30, cols: 6 });
  });

  it("gives every desk its own position, centred on the origin", () => {
    const layout = buildLayout(10);
    const keys = new Set(layout.stations.map((s) => `${s.x}|${s.z}`));
    expect(keys.size).toBe(layout.capacity);
    const sumX = layout.stations.reduce((sum, s) => sum + s.x, 0);
    expect(Math.abs(sumX)).toBeLessThan(1e-9);
  });

  it("keeps the desk positions inside the bounds", () => {
    const { stations, bounds } = buildLayout(30);
    for (const s of stations) {
      expect(s.x).toBeGreaterThan(bounds.minX);
      expect(s.x).toBeLessThan(bounds.maxX);
      expect(s.z).toBeGreaterThan(bounds.minZ);
      expect(s.z).toBeLessThan(bounds.maxZ);
    }
  });
});

describe("assignDesks", () => {
  it("seats new agents on the lowest free desks", () => {
    const slots = assignDesks(new Map(), ["a", "b", "c"]);
    expect([...slots.values()].sort()).toEqual([0, 1, 2]);
  });

  it("never moves an agent that is still there", () => {
    const first = assignDesks(new Map(), ["a", "b", "c"]);
    const second = assignDesks(first, ["c", "a", "b", "d"]);
    for (const id of ["a", "b", "c"]) {
      expect(second.get(id)).toBe(first.get(id));
    }
    expect(second.get("d")).toBe(3);
  });

  it("frees the desk of a removed agent for the next newcomer", () => {
    const first = assignDesks(new Map(), ["a", "b", "c"]);
    const freed = first.get("b");
    const second = assignDesks(first, ["a", "c", "d"]);
    expect(second.get("d")).toBe(freed);
    expect(second.get("a")).toBe(first.get("a"));
  });

  it("never gives two agents the same desk", () => {
    const slots = assignDesks(
      new Map([
        ["a", 1],
        ["b", 1],
      ]),
      ["a", "b", "c"],
    );
    expect(new Set(slots.values()).size).toBe(3);
  });

  it("counts the desks needed from the highest one in use", () => {
    expect(desksNeeded(new Map())).toBe(0);
    expect(
      desksNeeded(
        new Map([
          ["a", 0],
          ["b", 6],
        ]),
      ),
    ).toBe(7);
  });
});
