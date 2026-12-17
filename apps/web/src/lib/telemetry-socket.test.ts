import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  backoffDelay,
  ReconnectingSocket,
  type ConnectionStatus,
} from "@/lib/telemetry-socket";
import { FakeWebSocket } from "@/test/fake-websocket";

describe("ReconnectingSocket (spec 026)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWebSocket.install();
  });
  afterEach(() => {
    vi.useRealTimers();
    FakeWebSocket.uninstall();
  });

  function make() {
    const statuses: ConnectionStatus[] = [];
    const opens = vi.fn();
    const closes: number[] = [];
    const socket = new ReconnectingSocket(
      {
        onOpen: opens,
        onMessage: vi.fn(),
        onStatus: (status) => statuses.push(status),
        onClose: (code) => closes.push(code),
      },
      { url: "ws://api.test/telemetry", delayFor: (n) => 1000 * 2 ** n },
    );
    return { socket, statuses, opens, closes };
  }

  it("grows the delay between attempts and recovers on open (CA14)", () => {
    expect(backoffDelay(0)).toBeLessThan(1300);
    expect(backoffDelay(10)).toBeLessThanOrEqual(15_250);
    const { socket, statuses, opens } = make();
    socket.connect();
    FakeWebSocket.last().open();
    expect(statuses).toEqual(["connecting", "connected"]);
    expect(opens).toHaveBeenCalledTimes(1);

    FakeWebSocket.last().serverClose(1006);
    expect(statuses.at(-1)).toBe("reconnecting");
    vi.advanceTimersByTime(999);
    expect(FakeWebSocket.instances).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(2);
    // The second failure waits twice as long.
    FakeWebSocket.last().serverClose(1006);
    vi.advanceTimersByTime(1999);
    expect(FakeWebSocket.instances).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(FakeWebSocket.instances).toHaveLength(3);
    FakeWebSocket.last().open();
    expect(statuses.at(-1)).toBe("connected");
    // After a success the backoff starts over.
    FakeWebSocket.last().serverClose(1006);
    vi.advanceTimersByTime(1000);
    expect(FakeWebSocket.instances).toHaveLength(4);
  });

  it("reports disconnected after repeated failures and retries on demand", () => {
    const { socket, statuses } = make();
    socket.connect();
    for (let n = 0; n < 5; n += 1) {
      FakeWebSocket.last().serverClose(1006);
      vi.advanceTimersByTime(60_000);
    }
    expect(statuses).toContain("disconnected");
    const before = FakeWebSocket.instances.length;
    socket.retryNow();
    expect(FakeWebSocket.instances.length).toBe(before + 1);
  });

  it("closes the connection and stops reconnecting for good (CA15)", () => {
    const { socket } = make();
    socket.connect();
    FakeWebSocket.last().open();
    const live = FakeWebSocket.last();
    socket.close();
    expect(live.closedByClient).toBe(true);
    vi.advanceTimersByTime(120_000);
    expect(FakeWebSocket.instances).toHaveLength(1);
  });

  it("sends only while open and ignores malformed frames", () => {
    const { socket } = make();
    socket.connect();
    expect(socket.send("subscribe", { channel: "account" })).toBe(false);
    FakeWebSocket.last().open();
    expect(socket.send("subscribe", { channel: "account" })).toBe(true);
    expect(FakeWebSocket.last().sent).toEqual([
      JSON.stringify({ event: "subscribe", data: { channel: "account" } }),
    ]);
    expect(() => FakeWebSocket.last().receiveRaw("{not json")).not.toThrow();
  });
});
