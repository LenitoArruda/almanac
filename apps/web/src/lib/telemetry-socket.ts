import { getApiUrl } from "@/lib/env";
import type { TelemetryChannel, TelemetryEvent } from "@/lib/api/telemetry";

export type ConnectionStatus =
  "connecting" | "connected" | "reconnecting" | "disconnected";

export type ServerMessage =
  | { event: "telemetry"; channel: TelemetryChannel; data: TelemetryEvent }
  | {
      event: "subscribed";
      data: { channel: TelemetryChannel; agentId?: string };
    }
  | {
      event: "refused";
      data: { channel?: TelemetryChannel; agentId?: string; reason: string };
    }
  | { event: "unsubscribed"; data: unknown };

export type SocketHandlers = {
  onOpen: () => void;
  onMessage: (message: ServerMessage) => void;
  onStatus: (status: ConnectionStatus) => void;
  /** Called with the close code each time an established or attempted connection ends. */
  onClose: (code: number) => void;
};

export type SocketOptions = {
  url?: string;
  /** Delay before reconnect attempt `n` (0-based), in ms. */
  delayFor?: (attempt: number) => number;
  /** Failed attempts in a row after which the status turns "disconnected". */
  disconnectedAfter?: number;
};

/** 1 s, 2 s, 4 s ... up to 15 s, with a little jitter so tabs do not reconnect in lockstep. */
export function backoffDelay(attempt: number): number {
  const base = Math.min(1000 * 2 ** attempt, 15_000);
  return base + Math.floor(Math.random() * 250);
}

export function telemetryUrl(): string {
  return `${getApiUrl().replace(/^http/i, "ws")}/telemetry`;
}

/**
 * One WebSocket that reconnects by itself with a growing interval (CA14) and
 * stops for good on `close()` (CA15). It carries no state of the agents: on
 * every open the owner re-synchronizes from the API.
 */
export class ReconnectingSocket {
  private socket: WebSocket | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private stopped = false;
  private opened = false;
  private readonly delayFor: (attempt: number) => number;
  private readonly disconnectedAfter: number;
  private readonly url: string;

  constructor(
    private readonly handlers: SocketHandlers,
    options: SocketOptions = {},
  ) {
    this.delayFor = options.delayFor ?? backoffDelay;
    this.disconnectedAfter = options.disconnectedAfter ?? 5;
    this.url = options.url ?? telemetryUrl();
  }

  connect(): void {
    if (this.stopped || this.socket) return;
    this.handlers.onStatus(this.attempt === 0 ? "connecting" : "reconnecting");
    let socket: WebSocket;
    try {
      socket = new WebSocket(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    this.opened = false;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      this.opened = true;
      this.attempt = 0;
      this.handlers.onStatus("connected");
      this.handlers.onOpen();
    };
    socket.onmessage = (event: MessageEvent) => {
      if (this.socket !== socket || typeof event.data !== "string") return;
      try {
        this.handlers.onMessage(JSON.parse(event.data) as ServerMessage);
      } catch {
        // A malformed frame is ignored; the connection stays.
      }
    };
    socket.onclose = (event: CloseEvent) => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.handlers.onClose(event.code);
      this.scheduleReconnect();
    };
    // `onclose` always follows an error; nothing to do here.
    socket.onerror = () => undefined;
  }

  send(event: string, data: unknown): boolean {
    if (this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify({ event, data }));
    return true;
  }

  get isOpen(): boolean {
    return this.opened && this.socket?.readyState === WebSocket.OPEN;
  }

  /** Reconnects right away (the "Retry now" button), restarting the backoff. */
  retryNow(): void {
    if (this.stopped) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.attempt = 0;
    if (this.socket) {
      const socket = this.socket;
      this.socket = null;
      socket.onclose = null;
      socket.close();
    }
    this.connect();
  }

  close(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = null;
      socket.onmessage = null;
      socket.onclose = null;
      socket.close();
    }
  }

  private scheduleReconnect(): void {
    if (this.stopped) return;
    const delay = this.delayFor(this.attempt);
    this.attempt += 1;
    this.handlers.onStatus(
      this.attempt >= this.disconnectedAfter ? "disconnected" : "reconnecting",
    );
    this.timer = setTimeout(() => {
      this.timer = null;
      this.connect();
    }, delay);
  }
}
