import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import {
  getLiveSnapshot,
  type LiveSnapshot,
  type TelemetryChannel,
  type TelemetryEvent,
} from "@/lib/api/telemetry";
import {
  applyEvent,
  applySnapshot,
  EMPTY_STATE,
  rowsOf,
  type AgentRow,
  type LiveState,
} from "@/lib/live-agents";
import {
  ReconnectingSocket,
  type ConnectionStatus,
  type ServerMessage,
  type SocketOptions,
} from "@/lib/telemetry-socket";

type Action =
  | { type: "snapshot"; snapshot: LiveSnapshot; replace: boolean }
  | { type: "event"; channel: TelemetryChannel; event: TelemetryEvent };

function reduce(state: LiveState, action: Action): LiveState {
  return action.type === "snapshot"
    ? applySnapshot(state, action.snapshot, { replace: action.replace })
    : applyEvent(state, action.channel, action.event);
}

export type LiveAgents = {
  rows: AgentRow[];
  /** `loading` until the first complete state; `error` when it could not be loaded. */
  status: "loading" | "ready" | "error";
  connection: ConnectionStatus;
  /** Loads the state again after an error. */
  retry: () => void;
  /** Reconnects right away. */
  reconnect: () => void;
};

const ACK_TIMEOUT_MS = 5000;

/**
 * Live agents of the account (spec 026). On every (re)connection it subscribes
 * to the account channel, reads the state from the API, subscribes to every
 * agent and reads the state again, so no event can fall between the two; events
 * that arrive meanwhile wait and are applied on top (CA14).
 */
export function useLiveAgents(socketOptions?: SocketOptions): LiveAgents {
  const [state, dispatch] = useReducer(reduce, EMPTY_STATE);
  const [status, setStatus] = useState<LiveAgents["status"]>("loading");
  const [connection, setConnection] = useState<ConnectionStatus>("connecting");
  const [attempt, setAttempt] = useState(0);
  const socketRef = useRef<ReconnectingSocket | null>(null);
  const optionsRef = useRef(socketOptions);

  useEffect(() => {
    let alive = true;
    // Incremented on each open: an older synchronization stops when a newer one starts.
    let generation = 0;
    let buffer: { channel: TelemetryChannel; event: TelemetryEvent }[] | null =
      null;
    const acks = new Map<string, () => void>();
    const subscribed = new Set<string>();

    const subscribeAgent = (agentId: string) =>
      new Promise<void>((resolve) => {
        const socket = socketRef.current;
        if (!socket) return resolve();
        const timer = setTimeout(() => {
          acks.delete(agentId);
          resolve();
        }, ACK_TIMEOUT_MS);
        acks.set(agentId, () => {
          clearTimeout(timer);
          acks.delete(agentId);
          resolve();
        });
        if (!socket.send("subscribe", { channel: "agent", agentId })) {
          clearTimeout(timer);
          acks.delete(agentId);
          resolve();
        } else {
          subscribed.add(agentId);
        }
      });

    async function synchronize(mine: number) {
      buffer = [];
      subscribed.clear();
      socketRef.current?.send("subscribe", { channel: "account" });
      try {
        const first = await getLiveSnapshot();
        if (!alive || mine !== generation) return;
        let snapshot = first;
        if (first.agents.length > 0) {
          await Promise.all(first.agents.map((a) => subscribeAgent(a.id)));
          if (!alive || mine !== generation) return;
          // Whatever happened between the first read and the subscriptions.
          snapshot = await getLiveSnapshot();
          if (!alive || mine !== generation) return;
          await Promise.all(
            snapshot.agents
              .filter((a) => !subscribed.has(a.id))
              .map((a) => subscribeAgent(a.id)),
          );
          if (!alive || mine !== generation) return;
        }
        dispatch({ type: "snapshot", snapshot, replace: true });
        const queued = buffer;
        buffer = null;
        for (const item of queued) handle(item.channel, item.event);
        setStatus("ready");
      } catch {
        if (!alive || mine !== generation) return;
        buffer = null;
        // Keep what was shown (if anything); the page offers "Try again".
        setStatus((current) => (current === "ready" ? current : "error"));
      }
    }

    async function refresh() {
      try {
        const snapshot = await getLiveSnapshot();
        if (alive) dispatch({ type: "snapshot", snapshot, replace: false });
      } catch {
        // The next reconnection resynchronizes.
      }
    }

    function handle(channel: TelemetryChannel, event: TelemetryEvent) {
      dispatch({ type: "event", channel, event });
      if (
        channel === "account" &&
        event.type === "agent.created" &&
        !subscribed.has(event.agentId)
      ) {
        // A run may start before the subscription is in place: read the state once it is.
        void subscribeAgent(event.agentId).then(() => refresh());
      }
    }

    function onMessage(message: ServerMessage) {
      if (message.event === "subscribed" || message.event === "refused") {
        const agentId = message.data.agentId;
        if (agentId) acks.get(agentId)?.();
        return;
      }
      if (message.event !== "telemetry") return;
      const { channel, data: event } = message;
      if (buffer) {
        buffer.push({ channel, event });
        return;
      }
      handle(channel, event);
    }

    const socket = new ReconnectingSocket(
      {
        onOpen: () => {
          generation += 1;
          void synchronize(generation);
        },
        onMessage,
        onStatus: (next) => {
          if (alive) setConnection(next);
        },
        onClose: (code) => {
          generation += 1;
          buffer = null;
          // 4401: the session ended. Any call to the API now answers 401, which
          // ends the session in the console and leads to the login (CA12).
          if (code === 4401 || code === 1006 || code === 1008) {
            void getLiveSnapshot().catch(() => undefined);
          }
        },
      },
      optionsRef.current,
    );
    socketRef.current = socket;
    socket.connect();
    return () => {
      alive = false;
      socketRef.current = null;
      acks.clear();
      socket.close();
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setStatus("loading");
    setAttempt((n) => n + 1);
  }, []);
  const reconnect = useCallback(() => socketRef.current?.retryNow(), []);

  return { rows: rowsOf(state), status, connection, retry, reconnect };
}
