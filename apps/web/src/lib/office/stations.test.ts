import { describe, expect, it } from "vitest";
import { APPEARANCES, type AppearanceKey } from "./appearance";
import { buildLayout } from "./layout";
import {
  assignSpots,
  isMidRun,
  RETURN_DELAY_S,
  serviceObstacles,
  settleStation,
  SLOT_PITCH_X,
  SLOT_PITCH_Z,
  stationFor,
} from "./stations";

describe("stationFor", () => {
  it("sends acting and observing to the tools station, approval to the manager", () => {
    expect(stationFor("acting")).toBe("tools");
    expect(stationFor("observing")).toBe("tools");
    expect(stationFor("awaiting_approval")).toBe("manager");
  });

  it("keeps every other state, finished ones included, at the own desk", () => {
    const away: AppearanceKey[] = ["acting", "observing", "awaiting_approval"];
    for (const key of Object.keys(APPEARANCES) as AppearanceKey[]) {
      if (away.includes(key)) continue;
      expect(stationFor(key)).toBe("desk");
    }
  });

  it("tells the steps between two actions from the states that end a run", () => {
    for (const key of ["planning", "reasoning", "iterating"] as const) {
      expect(isMidRun(key)).toBe(true);
    }
    for (const key of ["achieved", "failed", "idle", "asleep"] as const) {
      expect(isMidRun(key)).toBe(false);
    }
  });
});

describe("settleStation", () => {
  const base = { current: "tools", wishSince: 10, now: 10 } as const;

  it("leaves for a station at once", () => {
    expect(
      settleStation({
        current: "desk",
        wish: "tools",
        wishSince: 0,
        now: 0,
        midRun: false,
      }),
    ).toBe("tools");
    expect(settleStation({ ...base, wish: "manager", midRun: true })).toBe(
      "manager",
    );
  });

  it("lingers between two steps of a run, then walks home", () => {
    const wish = "desk";
    expect(settleStation({ ...base, wish, midRun: true })).toBe("tools");
    expect(
      settleStation({ ...base, wish, midRun: true, now: 10 + RETURN_DELAY_S }),
    ).toBe("desk");
  });

  it("walks home at once when the run ended or the agent went idle (CA1, CA2)", () => {
    expect(settleStation({ ...base, wish: "desk", midRun: false })).toBe(
      "desk",
    );
  });
});

describe("assignSpots", () => {
  it("gives distinct spots, lowest first (CA3)", () => {
    const spots = assignSpots(new Map(), ["a", "b", "c"], 5);
    expect([...spots.values()]).toEqual([0, 1, 2]);
  });

  it("keeps the spot of whoever is still there and frees the rest", () => {
    const first = assignSpots(new Map(), ["a", "b", "c"], 5);
    const second = assignSpots(first, ["c", "d"], 5);
    expect(second.get("c")).toBe(first.get("c"));
    expect(second.get("d")).toBe(0);
  });

  it("leaves the ones beyond the capacity without a spot, until one frees up", () => {
    const first = assignSpots(new Map(), ["a", "b", "c"], 2);
    expect(first.has("c")).toBe(false);
    const later = assignSpots(first, ["b", "c"], 2);
    expect(later.get("b")).toBe(first.get("b"));
    expect(later.get("c")).toBe(first.get("a"));
    expect(new Set(later.values()).size).toBe(2);
  });

  it("drops spots that no longer exist (the office shrank)", () => {
    const next = assignSpots(new Map([["a", 9]]), ["a"], 4);
    expect(next.get("a")).toBe(0);
  });
});

describe("buildService", () => {
  it("has a spot for every agent at each shared station, up to 30 agents", () => {
    for (const n of [1, 4, 10, 17, 30]) {
      const { service, capacity } = buildLayout(n);
      for (const station of [service.tools, service.manager]) {
        expect(station.slots.length).toBeGreaterThanOrEqual(
          Math.min(n, capacity),
        );
      }
    }
  });

  it("spaces the spots so two robots never stand on each other", () => {
    const { service } = buildLayout(30);
    for (const station of [service.tools, service.manager]) {
      for (const [i, a] of station.slots.entries()) {
        for (const b of station.slots.slice(i + 1)) {
          const apart = Math.hypot(a.x - b.x, a.z - b.z);
          expect(apart).toBeGreaterThanOrEqual(
            Math.min(SLOT_PITCH_X, SLOT_PITCH_Z) - 1e-9,
          );
        }
      }
    }
  });

  it("puts the strip behind the first row and inside the bounds, away from the furniture", () => {
    for (const n of [1, 12, 30]) {
      const layout = buildLayout(n);
      const { service, bounds, stations } = layout;
      const firstRowZ = stations[0]?.z ?? 0;
      expect(service.laneZ).toBeLessThan(firstRowZ);
      const furniture = serviceObstacles(service);
      for (const station of [service.tools, service.manager]) {
        for (const slot of station.slots) {
          expect(slot.z).toBeLessThan(service.laneZ);
          expect(slot.x).toBeGreaterThan(bounds.minX);
          expect(slot.x).toBeLessThan(bounds.maxX);
          expect(slot.z).toBeGreaterThan(bounds.minZ);
          for (const f of furniture) {
            const inside =
              Math.abs(slot.x - f.x) < f.width / 2 + 0.4 &&
              Math.abs(slot.z - f.z) < f.depth / 2 + 0.4;
            expect(inside).toBe(false);
          }
        }
      }
      for (const f of furniture) {
        expect(f.z - f.depth / 2).toBeGreaterThan(bounds.minZ);
      }
    }
  });

  it("keeps the manager desk clear of the water cooler against the back wall", () => {
    const { service, bounds } = buildLayout(4);
    expect(service.manager.x + service.manager.width / 2).toBeLessThan(
      bounds.maxX - 2.2 - 0.3,
    );
  });
});

describe("buildRest (spec 031)", () => {
  it("has a spot for every agent, in rows below the last lane and inside the bounds", () => {
    for (const n of [1, 4, 10, 17, 30]) {
      const layout = buildLayout(n);
      const { rest } = layout.service;
      const lastRowZ = layout.stations[layout.stations.length - 1]?.z ?? 0;
      expect(rest.slots.length).toBeGreaterThanOrEqual(
        Math.min(n, layout.capacity),
      );
      for (const slot of rest.slots) {
        expect(slot.z).toBeGreaterThan(lastRowZ + 2.15);
        expect(slot.z).toBeLessThan(rest.furnitureZ);
        expect(slot.x).toBeGreaterThan(layout.bounds.minX);
        expect(slot.x).toBeLessThan(layout.bounds.maxX);
      }
      expect(layout.bounds.maxZ).toBeGreaterThanOrEqual(
        rest.furnitureZ + rest.furnitureDepth,
      );
    }
  });

  it("spaces the spots so two people never stand on each other", () => {
    const { rest } = buildLayout(30).service;
    for (const [i, a] of rest.slots.entries()) {
      for (const b of rest.slots.slice(i + 1)) {
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(
          Math.min(SLOT_PITCH_X, SLOT_PITCH_Z) - 1e-9,
        );
      }
    }
  });

  it("is not a station wish: the states still go to the desk, tools and manager", () => {
    expect(buildLayout(4).service.rest.kind).toBe("rest");
    expect(stationFor("asleep")).toBe("desk");
    expect(stationFor("idle")).toBe("desk");
  });
});
