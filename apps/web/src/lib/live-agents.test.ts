import { describe, expect, it } from "vitest";
import type {
  LiveAgentSnapshot,
  LiveRunView,
  LiveSnapshot,
  TelemetryEvent,
} from "@/lib/api/telemetry";
import {
  applyEvent,
  applySnapshot,
  displayRunOf,
  EMPTY_STATE,
  rowsOf,
  type LiveState,
} from "@/lib/live-agents";

const run = (id: string, over: Partial<LiveRunView> = {}): LiveRunView => ({
  runId: id,
  source: "manual",
  originAgentId: null,
  state: "reasoning",
  reason: "thinking",
  action: null,
  observation: null,
  iteration: 1,
  approval: null,
  blocked: null,
  startedAt: "2026-12-17T10:00:00.000Z",
  updatedAt: "2026-12-17T10:00:00.000Z",
  ...over,
});

const agent = (
  id: string,
  over: Partial<LiveAgentSnapshot> = {},
): LiveAgentSnapshot => ({
  id,
  name: `Agent ${id}`,
  status: "active",
  seq: 100,
  activeRuns: [],
  activeRunCount: 0,
  lastRun: null,
  ...over,
});

const snapshot = (
  agents: LiveAgentSnapshot[],
  over: Partial<LiveSnapshot> = {},
): LiveSnapshot => ({
  serverTime: "2026-12-17T10:00:00.000Z",
  accountSeq: 50,
  agents,
  ...over,
});

let seq = 1000;
const stateEvent = (
  agentId: string,
  runId: string,
  state: Extract<TelemetryEvent, { type: "run.state" }>["state"],
  over: Record<string, unknown> = {},
): TelemetryEvent =>
  ({
    type: "run.state",
    agentId,
    runId,
    seq: (seq += 1),
    at: "2026-12-17T10:00:05.000Z",
    source: "manual",
    originAgentId: null,
    startedAt: "2026-12-17T10:00:01.000Z",
    state,
    previousState: null,
    reason: `to ${state}`,
    action: null,
    observation: null,
    iteration: 1,
    approval: null,
    blocked: null,
    ...over,
  }) as TelemetryEvent;

const load = (agents: LiveAgentSnapshot[]): LiveState =>
  applySnapshot(EMPTY_STATE, snapshot(agents), { replace: true });

const only = (state: LiveState, id: string) => {
  const row = rowsOf(state).find((item) => item.agent.id === id);
  if (!row) throw new Error("no row");
  return row;
};

describe("live agents state (spec 026)", () => {
  it("starts from the snapshot, with runs in progress already in the right state (CA1)", () => {
    const state = load([
      agent("a", {
        activeRuns: [run("r1", { state: "awaiting_approval" })],
        activeRunCount: 1,
      }),
      agent("b"),
    ]);
    expect(rowsOf(state).map((row) => row.agent.name)).toEqual([
      "Agent a",
      "Agent b",
    ]);
    expect(only(state, "a").run?.state).toBe("awaiting_approval");
    expect(only(state, "b").run).toBeNull();
  });

  it("follows a run through its states and keeps the final one visible (CA3, CA7)", () => {
    let state = load([agent("a")]);
    const steps = ["perceiving", "reasoning", "acting", "achieved"] as const;
    for (const step of steps) {
      state = applyEvent(state, "agent", stateEvent("a", "r1", step));
      expect(only(state, "a").run?.state).toBe(step);
    }
    expect(only(state, "a").activeCount).toBe(0);
    // Still there: the final state stays until the next run (CA7).
    expect(displayRunOf(state.agents.a!)?.state).toBe("achieved");
  });

  it("never goes back to an older state, even with repeated or out-of-order events (CA9)", () => {
    let state = load([agent("a")]);
    const first = stateEvent("a", "r1", "perceiving");
    const second = stateEvent("a", "r1", "acting");
    state = applyEvent(state, "agent", second);
    state = applyEvent(state, "agent", first);
    state = applyEvent(state, "agent", second);
    expect(only(state, "a").run?.state).toBe("acting");
    const done = stateEvent("a", "r1", "failed");
    state = applyEvent(state, "agent", done);
    // A late intermediate event cannot reopen a finished run.
    state = applyEvent(state, "agent", {
      ...stateEvent("a", "r1", "reasoning"),
    });
    expect(only(state, "a").run?.state).toBe("failed");
  });

  it("shows the most recent of several active runs and counts them (CA9)", () => {
    let state = load([agent("a")]);
    state = applyEvent(
      state,
      "agent",
      stateEvent("a", "old", "acting", {
        startedAt: "2026-12-17T10:00:00.000Z",
      }),
    );
    state = applyEvent(
      state,
      "agent",
      stateEvent("a", "new", "reasoning", {
        startedAt: "2026-12-17T10:01:00.000Z",
        source: "webhook",
      }),
    );
    expect(only(state, "a")).toMatchObject({
      activeCount: 2,
      run: { runId: "new", source: "webhook" },
    });
    state = applyEvent(state, "agent", stateEvent("a", "new", "achieved"));
    // The older run is still going: that is what to show.
    expect(only(state, "a")).toMatchObject({
      activeCount: 1,
      run: { runId: "old", state: "acting" },
    });
  });

  it("shows the source of webhook, cron and chained runs (CA4)", () => {
    let state = load([agent("a")]);
    state = applyEvent(
      state,
      "agent",
      stateEvent("a", "r1", "perceiving", {
        source: "agent",
        originAgentId: "other",
      }),
    );
    expect(only(state, "a").run).toMatchObject({
      source: "agent",
      originAgentId: "other",
    });
  });

  it("adds, renames, deactivates and removes agents from the account channel (CA8)", () => {
    let state = load([agent("a")]);
    state = applyEvent(state, "account", {
      type: "agent.created",
      agentId: "n",
      seq: 2000,
      at: "2026-12-17T10:00:10.000Z",
      name: "New one",
      status: "inactive",
    });
    expect(rowsOf(state).map((row) => row.agent.name)).toContain("New one");
    state = applyEvent(state, "agent", {
      type: "agent.updated",
      agentId: "n",
      seq: 2001,
      at: "2026-12-17T10:00:11.000Z",
      name: "Renamed",
      status: "active",
    });
    expect(state.agents.n).toMatchObject({ name: "Renamed", status: "active" });
    state = applyEvent(state, "account", {
      type: "agent.removed",
      agentId: "n",
      seq: 2002,
      at: "2026-12-17T10:00:12.000Z",
    });
    expect(state.agents.n).toBeUndefined();
    // A late duplicate of the creation does not bring it back.
    state = applyEvent(state, "account", {
      type: "agent.created",
      agentId: "n",
      seq: 2000,
      at: "2026-12-17T10:00:10.000Z",
      name: "New one",
      status: "inactive",
    });
    expect(state.agents.n).toBeUndefined();
  });

  it("ignores an agent update older than what it already knows", () => {
    let state = load([agent("a")]);
    state = applyEvent(state, "agent", {
      type: "agent.updated",
      agentId: "a",
      seq: 1,
      at: "2026-12-17T09:00:00.000Z",
      name: "Stale",
      status: "inactive",
    });
    expect(state.agents.a?.name).toBe("Agent a");
  });

  it("ignores events of an agent it does not know", () => {
    const state = applyEvent(
      load([agent("a")]),
      "agent",
      stateEvent("ghost", "r1", "acting"),
    );
    expect(Object.keys(state.agents)).toEqual(["a"]);
  });

  it("resynchronizes: the snapshot replaces the agents and keeps events newer than it (CA14)", () => {
    let state = load([agent("a"), agent("gone")]);
    state = applyEvent(state, "agent", stateEvent("a", "r1", "acting", {}));
    const newer = stateEvent("a", "r2", "reasoning", {
      startedAt: "2026-12-17T10:02:00.000Z",
    });
    state = applyEvent(state, "agent", newer);
    // The snapshot was taken before r2's event: it does not know r2 yet.
    const resync = snapshot([
      agent("a", {
        seq: (newer as { seq: number }).seq - 1,
        activeRuns: [run("r1", { state: "perceiving" })],
        activeRunCount: 1,
      }),
      agent("added"),
    ]);
    state = applySnapshot(state, resync, { replace: true });
    expect(Object.keys(state.agents).sort()).toEqual(["a", "added"]);
    expect(state.agents.a?.runs.r2?.state).toBe("reasoning");
    // r1 comes from the snapshot (its stream state was older than the snapshot).
    expect(state.agents.a?.runs.r1?.state).toBe("perceiving");
  });

  it("does not lose a final state that happened while disconnected (CA14)", () => {
    let state = load([
      agent("a", { activeRuns: [run("r1")], activeRunCount: 1 }),
    ]);
    expect(only(state, "a").activeCount).toBe(1);
    state = applySnapshot(
      state,
      snapshot([
        agent("a", {
          seq: 300,
          lastRun: run("r1", { state: "achieved" }),
        }),
      ]),
      { replace: true },
    );
    expect(only(state, "a")).toMatchObject({
      activeCount: 0,
      run: { runId: "r1", state: "achieved" },
    });
  });

  it("keeps a bounded number of finished runs per agent", () => {
    let state = load([agent("a")]);
    for (let n = 0; n < 12; n += 1) {
      state = applyEvent(
        state,
        "agent",
        stateEvent("a", `r${n}`, "achieved", {
          startedAt: `2026-12-17T10:${String(n).padStart(2, "0")}:00.000Z`,
        }),
      );
    }
    expect(Object.keys(state.agents.a!.runs).length).toBeLessThanOrEqual(3);
    expect(only(state, "a").run?.runId).toBe("r11");
  });

  it("shows the guardrail block with its stage and category (CA6)", () => {
    const state = applyEvent(
      load([agent("a")]),
      "agent",
      stateEvent("a", "r1", "blocked", {
        blocked: { stage: "output", category: "credentials" },
      }),
    );
    expect(only(state, "a").run?.blocked).toEqual({
      stage: "output",
      category: "credentials",
    });
  });
});
