export type TelemetryConfig = {
  /** WebSocket connections per account. */
  maxConnectionsPerAccount: number;
  /** Agent subscriptions per connection. */
  maxSubscriptionsPerConnection: number;
  /** Events per second delivered per agent on one connection; above it they are grouped. */
  maxEventsPerSecond: number;
  /** How often the session of every open connection is checked again (CA12: at most 30 s). */
  sessionCheckIntervalMs: number;
  /** Bytes queued for a client that does not read before it is disconnected. */
  maxBufferedBytes: number;
};

function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/** Limits come from the environment; anything invalid falls back to the safe default (spec 017 rule). */
export function readTelemetryConfig(
  env: NodeJS.ProcessEnv = process.env,
): TelemetryConfig {
  return {
    maxConnectionsPerAccount: positiveInt(env.TELEMETRY_MAX_CONNECTIONS, 5),
    maxSubscriptionsPerConnection: positiveInt(
      env.TELEMETRY_MAX_SUBSCRIPTIONS,
      200,
    ),
    maxEventsPerSecond: positiveInt(env.TELEMETRY_MAX_EVENTS_PER_SECOND, 20),
    sessionCheckIntervalMs: Math.min(
      positiveInt(env.TELEMETRY_SESSION_CHECK_SECONDS, 15) * 1000,
      30_000,
    ),
    maxBufferedBytes: 4 * 1024 * 1024,
  };
}

export const TELEMETRY_CONFIG = Symbol('TELEMETRY_CONFIG');
