import { describe, expect, it } from "vitest";
import type { AgentLive, AgentRow, RunLive } from "@/lib/live-agents";
import { buildRobots, diffRobots, type RobotModel } from "./robots";

const NOW = Date.parse("2026-12-17T12:00:00.000Z");

const run = (over: Partial<RunLive> = {}): RunLive => ({
  runId: "r1",
  source: "manual",
  originAgentId: null,
  state: "reasoning",
  reason: null,
  action: null,
  observation: null,
  iteration: 1,
  approval: null,
  blocked: null,
  startedAt: new Date(NOW - 5000).toISOString(),
  updatedAt: new Date(NOW - 1000).toISOString(),
  seq: 1,
  ...over,
});
const row = (
  id: string,
  over: Partial<AgentLive> = {},
  current: RunLive | null = null,
): AgentRow => ({
  agent: {
    id,
    name: `Agent ${id}`,
    status: "active",
    metaAt: "2026-12-17T10:00:00.000Z",
    runs: {},
    ...over,
  },
  run: current,
  activeCount: current ? 1 : 0,
});
const byId = (robots: RobotModel[]) => new Map(robots.map((r) => [r.id, r]));

describe("buildRobots", () => {
  it("makes exactly one robot per agent", () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(`a${i}`));
    const robots = buildRobots(rows, NOW);
    expect(robots).toHaveLength(30);
    expect(new Set(robots.map((r) => r.id)).size).toBe(30);
  });

  it("maps the state of the run, and sleeping for inactive agents, to the look", () => {
    const robots = buildRobots(
      [
        row("a", {}, run({ state: "acting" })),
        row("b"),
        row("c", { status: "inactive" }),
        row("d", {}, run({ state: "failed" })),
      ],
      NOW,
    );
    expect(robots.map((r) => r.appearance.key)).toEqual([
      "acting",
      "idle",
      "asleep",
      "failed",
    ]);
  });
});

describe("diffRobots", () => {
  const before = byId(buildRobots([row("a"), row("b")], NOW));

  it("reports nothing when nothing changed", () => {
    const diff = diffRobots(before, buildRobots([row("a"), row("b")], NOW));
    expect(diff).toEqual({ added: [], removed: [], changed: [] });
  });

  it("adds a created agent and removes a deleted one", () => {
    const diff = diffRobots(before, buildRobots([row("b"), row("c")], NOW));
    expect(diff.added.map((r) => r.id)).toEqual(["c"]);
    expect(diff.removed).toEqual(["a"]);
  });

  it("flags a renamed agent and a state or activation change", () => {
    const next = buildRobots(
      [
        row("a", { name: "Renamed" }),
        row("b", {}, run({ state: "observing" })),
      ],
      NOW,
    );
    const diff = diffRobots(before, next);
    expect(diff.changed.map((r) => r.id)).toEqual(["a", "b"]);
    const deactivated = diffRobots(
      before,
      buildRobots([row("a", { status: "inactive" }), row("b")], NOW),
    );
    expect(deactivated.changed.map((r) => [r.id, r.appearance.key])).toEqual([
      ["a", "asleep"],
    ]);
  });
});
