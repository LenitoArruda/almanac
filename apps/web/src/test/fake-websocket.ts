import { vi } from "vitest";

/** A WebSocket the test drives by hand: nothing touches the network. */
export class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  static install(): void {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket);
  }
  static uninstall(): void {
    vi.unstubAllGlobals();
  }
  static last(): FakeWebSocket {
    const socket = FakeWebSocket.instances.at(-1);
    if (!socket) throw new Error("No WebSocket was created");
    return socket;
  }

  readyState = FakeWebSocket.CONNECTING;
  closedByClient = false;
  readonly sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  /** Answers every agent subscription like the API does, so the page can proceed. */
  autoAck = false;

  send(data: string): void {
    this.sent.push(data);
    if (!this.autoAck) return;
    const message = JSON.parse(data) as {
      event: string;
      data: { channel?: string; agentId?: string };
    };
    if (message.event === "subscribe" && message.data.channel === "agent") {
      const { agentId } = message.data;
      setTimeout(
        () =>
          this.receive({
            event: "subscribed",
            data: { channel: "agent", agentId, seq: 0 },
          }),
        0,
      );
    }
  }
  /** Messages the client sent, parsed. */
  get messages(): { event: string; data: Record<string, unknown> }[] {
    return this.sent.map((raw) => JSON.parse(raw) as never);
  }
  close(): void {
    this.closedByClient = true;
    this.readyState = FakeWebSocket.CLOSED;
  }

  open(): void {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }
  receive(message: unknown): void {
    this.receiveRaw(JSON.stringify(message));
  }
  receiveRaw(raw: string): void {
    this.onmessage?.({ data: raw });
  }
  serverClose(code: number): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.({ code });
  }
}
