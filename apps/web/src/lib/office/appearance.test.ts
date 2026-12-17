import { describe, expect, it } from "vitest";
import type { LiveRunState } from "@/lib/api/telemetry";
import { APPEARANCES, appearanceOf, cssColor } from "./appearance";

const NOW = Date.parse("2026-12-17T12:00:00.000Z");
const run = (state: LiveRunState, ago = 0) => ({
  state,
  updatedAt: new Date(NOW - ago).toISOString(),
});

describe("APPEARANCES", () => {
  const all = Object.values(APPEARANCES);

  it("covers every run state, idle and asleep", () => {
    expect(all).toHaveLength(15);
  });

  it("gives each state its own glyph, pose and face, so colour is never the only cue", () => {
    expect(new Set(all.map((a) => a.glyph)).size).toBe(all.length);
    expect(new Set(all.map((a) => a.pose)).size).toBe(all.length);
    expect(new Set(all.map((a) => a.label)).size).toBe(all.length);
  });

  it("formats colours for CSS", () => {
    expect(cssColor(0x0a0b0c)).toBe("#0a0b0c");
  });
});

describe("appearanceOf", () => {
  it("shows the live state of a run in progress", () => {
    expect(appearanceOf(run("reasoning"), "active").key).toBe("reasoning");
    expect(appearanceOf(run("awaiting_approval"), "active").key).toBe(
      "awaiting_approval",
    );
    expect(appearanceOf(run("iterating"), "active").active).toBe(true);
  });

  it("is idle without a run and asleep when inactive", () => {
    expect(appearanceOf(null, "active").key).toBe("idle");
    expect(appearanceOf(null, "inactive").key).toBe("asleep");
  });

  it("keeps the final state of a run until the next run (spec 028)", () => {
    expect(appearanceOf(run("failed", 1000), "active").key).toBe("failed");
    expect(appearanceOf(run("achieved", 5000), "active").key).toBe("achieved");
    const veryOld = 7 * 24 * 3_600_000;
    for (const state of [
      "achieved",
      "exhausted",
      "failed",
      "rejected",
    ] as const) {
      expect(appearanceOf(run(state, veryOld), "active").key).toBe(state);
    }
  });

  it("puts a deactivated agent whose last run ended to sleep", () => {
    expect(appearanceOf(run("failed", 1000), "inactive").key).toBe("asleep");
  });

  it("keeps a run in progress even on an inactive agent", () => {
    expect(appearanceOf(run("acting"), "inactive").key).toBe("acting");
  });
});
