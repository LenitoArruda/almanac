import { act, renderHook, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ChainTriggeredEvent,
  LiveAgentSnapshot,
  LiveSnapshot,
} from "@/lib/api/telemetry";
import { FakeWebSocket } from "@/test/fake-websocket";
import { API, server } from "@/test/server";
import { useLiveAgents } from "./live-agents";

const agent = (
  id: string,
  over: Partial<LiveAgentSnapshot> = {},
): LiveAgentSnapshot => ({
  id,
  name: `Agent ${id}`,
  status: "active",
  chainTargetId: null,
  seq: 100,
  activeRuns: [],
  activeRunCount: 0,
  lastRun: null,
  ...over,
});

const current: { value: LiveSnapshot } = {
  value: {
    serverTime: "2026-12-17T10:00:00.000Z",
    accountSeq: 5,
    agents: [agent("a", { chainTargetId: "b" }), agent("b")],
  },
};

const pulse = (seq: number): ChainTriggeredEvent => ({
  type: "chain.triggered",
  agentId: "a",
  targetAgentId: "b",
  outcome: "accepted",
  reason: null,
  depth: 1,
  seq,
  at: "2026-12-17T10:00:30.000Z",
});

beforeEach(() => {
  FakeWebSocket.install();
  server.use(
    http.get(`${API}/telemetry/agents`, () => HttpResponse.json(current.value)),
  );
});
afterEach(() => FakeWebSocket.uninstall());

describe("useLiveAgents chain data (spec 029)", () => {
  it("gives the lines from the initial state and reports live pulses, not buffered ones (CA1, CA3)", async () => {
    const seen: ChainTriggeredEvent[] = [];
    const { result } = renderHook(() =>
      useLiveAgents(undefined, { onChain: (event) => seen.push(event) }),
    );
    await waitFor(() =>
      expect(FakeWebSocket.instances.length).toBeGreaterThan(0),
    );
    const socket = FakeWebSocket.last();
    socket.autoAck = true;
    act(() => socket.open());
    await waitFor(() => expect(result.current.status).toBe("ready"));
    expect(result.current.links.map((l) => l.id)).toEqual(["a>b"]);

    act(() =>
      socket.receive({
        event: "telemetry",
        channel: "agent",
        data: pulse(200),
      }),
    );
    expect(seen.map((e) => e.seq)).toEqual([200]);
    // The pulse changes no state: the line stays and nothing else moves.
    expect(result.current.links.map((l) => l.id)).toEqual(["a>b"]);
  });
});
