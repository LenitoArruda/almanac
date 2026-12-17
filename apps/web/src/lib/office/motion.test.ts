import { describe, expect, it } from "vitest";
import type { AgentLive, AgentRow, RunLive } from "@/lib/live-agents";
import { buildMotion } from "./motion";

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
  startedAt: "2026-12-17T11:59:55.000Z",
  updatedAt: "2026-12-17T11:59:59.000Z",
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
    name: id,
    status: "active",
    metaAt: "2026-12-17T10:00:00.000Z",
    runs: {},
    ...over,
  },
  run: current,
  activeCount: current ? 1 : 0,
});

describe("buildMotion", () => {
  it("maps each agent to a station and a bubble", () => {
    const motion = buildMotion([
      row("tool", {}, run({ state: "acting", action: "calling web_search…" })),
      row("boss", {}, run({ state: "awaiting_approval" })),
      row("thinker", {}, run({ state: "reasoning", reason: "need data" })),
      row("idle"),
      row("sleepy", { status: "inactive" }),
    ]);
    expect(motion.get("tool")).toMatchObject({
      station: "tools",
      midRun: false,
      bubble: { primary: "calling web_search…" },
    });
    expect(motion.get("boss")?.station).toBe("manager");
    expect(motion.get("thinker")).toMatchObject({
      station: "desk",
      midRun: true,
    });
    expect(motion.get("idle")).toEqual({
      station: "desk",
      midRun: false,
      bubble: null,
    });
    expect(motion.get("sleepy")?.bubble).toBeNull();
  });

  it("sends the robot home when the run ends, and keeps the outcome visible", () => {
    const motion = buildMotion([row("a", {}, run({ state: "failed" }))]);
    expect(motion.get("a")).toMatchObject({
      station: "desk",
      bubble: { tone: "final" },
    });
  });

  it("sends a deactivated agent to sleep at its desk, with no bubble", () => {
    const motion = buildMotion([
      row("a", { status: "inactive" }, run({ state: "achieved" })),
    ]);
    expect(motion.get("a")).toEqual({
      station: "desk",
      midRun: false,
      bubble: null,
    });
  });
});
