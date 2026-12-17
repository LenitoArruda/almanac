import { describe, expect, it } from "vitest";
import type { LiveRunState } from "@/lib/api/telemetry";
import {
  APPEARANCES,
  appearanceOf,
  cssColor,
  FINISHED_VISIBLE_MS,
} from "./appearance";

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
    expect(appearanceOf(run("reasoning"), "active", NOW).key).toBe("reasoning");
    expect(appearanceOf(run("awaiting_approval"), "active", NOW).key).toBe(
      "awaiting_approval",
    );
    expect(appearanceOf(run("iterating"), "active", NOW).active).toBe(true);
  });

  it("is idle without a run and asleep when inactive", () => {
    expect(appearanceOf(null, "active", NOW).key).toBe("idle");
    expect(appearanceOf(null, "inactive", NOW).key).toBe("asleep");
  });

  it("shows a finished run for a while, then goes back to idle (or asleep)", () => {
    expect(appearanceOf(run("failed", 1000), "active", NOW).key).toBe("failed");
    expect(appearanceOf(run("achieved", 5000), "active", NOW).key).toBe(
      "achieved",
    );
    const stale = FINISHED_VISIBLE_MS + 1;
    expect(appearanceOf(run("failed", stale), "active", NOW).key).toBe("idle");
    expect(appearanceOf(run("failed", stale), "inactive", NOW).key).toBe(
      "asleep",
    );
  });

  it("keeps a run in progress even on an inactive agent", () => {
    expect(appearanceOf(run("acting"), "inactive", NOW).key).toBe("acting");
  });
});
