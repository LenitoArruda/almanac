import { describe, expect, it } from "vitest";
import type {
  ChainTriggeredEvent,
  LiveAgentSnapshot,
  LiveSnapshot,
  TelemetryEvent,
} from "@/lib/api/telemetry";
import {
  applyEvent,
  applySnapshot,
  chainLinksOf,
  EMPTY_STATE,
  type LiveState,
} from "@/lib/live-agents";
import {
  ARRIVAL_MS,
  ChainPulseTracker,
  PulseFeed,
  pulseFrame,
  REDUCED_HIGHLIGHT_MS,
  REFUSED_STOP,
  TRAVEL_MS,
  type ChainPulse,
} from "./chain";

const agent = (
  id: string,
  over: Partial<LiveAgentSnapshot> = {},
): LiveAgentSnapshot => ({
  id,
  name: `Agent ${id}`,
  status: "active",
  chainTargetId: null,
  seq: 1,
  activeRuns: [],
  activeRunCount: 0,
  lastRun: null,
  ...over,
});

const snapshot = (agents: LiveAgentSnapshot[]): LiveSnapshot => ({
  serverTime: "2026-12-17T10:00:00.000Z",
  accountSeq: 1,
  agents,
});

const load = (agents: LiveAgentSnapshot[]): LiveState =>
  applySnapshot(EMPTY_STATE, snapshot(agents), { replace: true });

let seq = 100;
const chain = (
  from: string,
  to: string,
  outcome: "accepted" | "refused" = "accepted",
  over: Partial<ChainTriggeredEvent> = {},
): ChainTriggeredEvent => ({
  type: "chain.triggered",
  agentId: from,
  targetAgentId: to,
  outcome,
  reason: outcome === "refused" ? "target_inactive" : null,
  depth: 1,
  seq: (seq += 1),
  at: "2026-12-17T10:00:10.000Z",
  ...over,
});

describe("chain lines from the state (spec 029)", () => {
  it("draws one line per enabled trigger from the initial state (CA1)", () => {
    const state = load([
      agent("a", { chainTargetId: "b" }),
      agent("b", { chainTargetId: "c" }),
      agent("c"),
      agent("d"),
    ]);
    expect(chainLinksOf(state).map((l) => [l.originId, l.targetId])).toEqual([
      ["a", "b"],
      ["b", "c"],
    ]);
  });

  it("leaves out a link whose target is not in the office, and one to itself", () => {
    const state = load([
      agent("a", { chainTargetId: "ghost" }),
      agent("b", { chainTargetId: "b" }),
    ]);
    expect(chainLinksOf(state)).toEqual([]);
  });

  it("creates, changes and removes a line live through agent.updated (CA2)", () => {
    let state = load([agent("a"), agent("b"), agent("c")]);
    const update = (
      chainTargetId: string | null,
      n: number,
    ): TelemetryEvent => ({
      type: "agent.updated",
      agentId: "a",
      name: "Agent a",
      status: "active",
      chainTargetId,
      seq: 500 + n,
      at: `2026-12-17T10:01:0${n}.000Z`,
    });
    state = applyEvent(state, "account", update("b", 1));
    expect(chainLinksOf(state).map((l) => l.id)).toEqual(["a>b"]);
    state = applyEvent(state, "agent", update("c", 2));
    expect(chainLinksOf(state).map((l) => l.id)).toEqual(["a>c"]);
    state = applyEvent(state, "agent", update(null, 3));
    expect(chainLinksOf(state)).toEqual([]);
  });

  it("keeps the line when an older event without the field arrives", () => {
    let state = load([agent("a", { chainTargetId: "b" }), agent("b")]);
    state = applyEvent(state, "agent", {
      type: "agent.updated",
      agentId: "a",
      name: "Renamed",
      status: "active",
      seq: 900,
      at: "2026-12-17T10:02:00.000Z",
    });
    expect(chainLinksOf(state)).toHaveLength(1);
  });

  it("brings a created agent with its trigger, and drops the line when the target is removed", () => {
    let state = load([agent("b")]);
    state = applyEvent(state, "account", {
      type: "agent.created",
      agentId: "a",
      name: "A",
      status: "active",
      chainTargetId: "b",
      seq: 700,
      at: "2026-12-17T10:03:00.000Z",
    });
    expect(chainLinksOf(state).map((l) => l.id)).toEqual(["a>b"]);
    state = applyEvent(state, "agent", {
      type: "agent.removed",
      agentId: "b",
      seq: 701,
      at: "2026-12-17T10:04:00.000Z",
    });
    expect(chainLinksOf(state)).toEqual([]);
  });

  it("does not change the state when a pulse arrives", () => {
    const state = load([agent("a", { chainTargetId: "b" }), agent("b")]);
    expect(applyEvent(state, "agent", chain("a", "b"))).toBe(state);
  });
});

describe("ChainPulseTracker (spec 029)", () => {
  it("turns a chain of three agents into pulses in order, each on its own line (CA5)", () => {
    const tracker = new ChainPulseTracker();
    const pulses = [chain("a", "b"), chain("b", "c")].map((event, i) =>
      tracker.accept(event, 1000 + i * 700),
    );
    expect(pulses.map((p) => [p?.originId, p?.targetId, p?.reaches])).toEqual([
      ["a", "b", true],
      ["b", "c", true],
    ]);
    expect(pulses[0]!.id).toBeLessThan(pulses[1]!.id);
    expect(pulses[0]!.startedAt).toBeLessThan(pulses[1]!.startedAt);
  });

  it("drops a repeated or older event of the same agent", () => {
    const tracker = new ChainPulseTracker();
    const event = chain("a", "b");
    expect(tracker.accept(event, 0)).not.toBeNull();
    expect(tracker.accept(event, 0)).toBeNull();
    expect(tracker.accept({ ...event, seq: event.seq - 1 }, 0)).toBeNull();
  });

  it("marks a refused trigger as one that never reaches the target (CA4)", () => {
    const tracker = new ChainPulseTracker();
    expect(tracker.accept(chain("a", "b", "refused"), 0)?.reaches).toBe(false);
  });
});

describe("pulseFrame (spec 029)", () => {
  const base: ChainPulse = {
    id: 1,
    originId: "a",
    targetId: "b",
    reaches: true,
    startedAt: 0,
  };

  it("travels from the origin to the target and flashes there when accepted (CA3)", () => {
    expect(pulseFrame(base, 0, false).position).toBe(0);
    const mid = pulseFrame(base, TRAVEL_MS / 2, false);
    expect(mid.position).toBeGreaterThan(0.4);
    expect(mid.position).toBeLessThan(0.6);
    const arrived = pulseFrame(base, TRAVEL_MS + 10, false);
    expect(arrived.position).toBeNull();
    expect(arrived.arrival).toBeGreaterThan(0.9);
    expect(pulseFrame(base, TRAVEL_MS + ARRIVAL_MS, false).done).toBe(true);
  });

  it("stops short of the target and never flashes it when refused (CA4)", () => {
    const refused = { ...base, reaches: false };
    let farthest = 0;
    for (let t = 0; t <= TRAVEL_MS * 2; t += 20) {
      const frame = pulseFrame(refused, t, false);
      farthest = Math.max(farthest, frame.position ?? 0);
      expect(frame.arrival).toBe(0);
    }
    expect(farthest).toBeLessThanOrEqual(REFUSED_STOP + 1e-9);
    expect(pulseFrame(refused, TRAVEL_MS + 10, false).stopMark).toBeGreaterThan(
      0,
    );
    expect(pulseFrame(refused, TRAVEL_MS * 3, false).done).toBe(true);
  });

  it("is a brief static highlight, with no moving pulse, under reduced motion (CA6)", () => {
    for (const reaches of [true, false]) {
      const pulse = { ...base, reaches };
      for (let t = 0; t < REDUCED_HIGHLIGHT_MS; t += 100) {
        const frame = pulseFrame(pulse, t, true);
        expect(frame.position).toBeNull();
        expect(frame.highlight).toBe(1);
        expect(frame.arrival).toBe(0);
        expect(frame.stopMark).toBe(0);
        expect(frame.done).toBe(false);
      }
      expect(pulseFrame(pulse, REDUCED_HIGHLIGHT_MS, true).done).toBe(true);
    }
  });
});

describe("PulseFeed", () => {
  it("delivers pulses in order to listeners until they unsubscribe", () => {
    const feed = new PulseFeed();
    const seen: number[] = [];
    const off = feed.subscribe((p) => seen.push(p.id));
    const tracker = new ChainPulseTracker();
    feed.emit(tracker.accept(chain("a", "b"), 0)!);
    feed.emit(tracker.accept(chain("b", "c"), 0)!);
    off();
    feed.emit(tracker.accept(chain("c", "d"), 0)!);
    expect(seen).toEqual([1, 2]);
  });
});
