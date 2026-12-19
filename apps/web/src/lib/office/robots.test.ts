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
    const robots = buildRobots(rows);
    expect(robots).toHaveLength(30);
    expect(new Set(robots.map((r) => r.id)).size).toBe(30);
  });

  it("maps a run in progress to its look, idle agents to idle and deactivated ones to sleeping", () => {
    const robots = buildRobots([
      row("a", {}, run({ state: "acting" })),
      row("b"),
      row("c", { status: "inactive" }),
      row("d", {}, run({ state: "failed" })),
    ]);
    expect(robots.map((r) => r.appearance.key)).toEqual([
      "acting",
      "idle",
      "asleep",
      "idle",
    ]);
  });
});

describe("diffRobots", () => {
  const before = byId(buildRobots([row("a"), row("b")]));

  it("reports nothing when nothing changed", () => {
    const diff = diffRobots(before, buildRobots([row("a"), row("b")]));
    expect(diff).toEqual({ added: [], removed: [], changed: [] });
  });

  it("adds a created agent and removes a deleted one", () => {
    const diff = diffRobots(before, buildRobots([row("b"), row("c")]));
    expect(diff.added.map((r) => r.id)).toEqual(["c"]);
    expect(diff.removed).toEqual(["a"]);
  });

  it("flags a renamed agent and a state or activation change", () => {
    const next = buildRobots([
      row("a", { name: "Renamed" }),
      row("b", {}, run({ state: "observing" })),
    ]);
    const diff = diffRobots(before, next);
    expect(diff.changed.map((r) => r.id)).toEqual(["a", "b"]);
    // With nothing running, an active agent is idle and a deactivated one
    // sleeps (spec 037), so deactivating (or reactivating) changes its look.
    const deactivated = diffRobots(
      before,
      buildRobots([row("a", { status: "inactive" }), row("b")]),
    );
    expect(deactivated.changed.map((r) => r.id)).toEqual(["a"]);
    const reactivated = diffRobots(
      byId(buildRobots([row("a", { status: "inactive" }), row("b")])),
      buildRobots([row("a"), row("b")]),
    );
    expect(reactivated.changed.map((r) => r.id)).toEqual(["a"]);
  });
});

describe("people in the models (spec 030)", () => {
  it("gives every agent a person that never changes, and both genders from four up", () => {
    const rows = Array.from({ length: 8 }, (_, i) => row(`p${i}`));
    const first = buildRobots(rows);
    const again = buildRobots([...rows].reverse()).reverse();
    expect(first.map((r) => r.person.key)).toEqual(
      again.map((r) => r.person.key),
    );
    expect(new Set(first.map((r) => r.person.gender)).size).toBe(2);
  });

  it("keeps the person when only the state changes, and flags a different person", () => {
    const [a] = buildRobots([row("p0")]);
    const [moved] = buildRobots([row("p0", {}, run({ state: "acting" }))]);
    expect(moved?.person.key).toBe(a?.person.key);
    const before = new Map([["p0", a as RobotModel]]);
    const other = {
      ...(a as RobotModel),
      person: { ...(a as RobotModel).person, key: "someone else" },
    };
    expect(diffRobots(before, [other]).changed).toHaveLength(1);
  });
});
