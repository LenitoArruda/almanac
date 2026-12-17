import type { ChainTriggeredEvent } from "@/lib/api/telemetry";

/**
 * Chain pulses as pure data (spec 029). The engine draws them; everything that
 * can be decided without a canvas (which events become pulses, in which order,
 * and what a pulse looks like at a given time) lives here and is unit tested.
 */

export type ChainPulse = {
  /** Unique per pulse, in the order the events were accepted. */
  id: number;
  originId: string;
  targetId: string;
  /** `false` when the trigger was refused: the pulse never reaches the target. */
  reaches: boolean;
  /** Wall-clock ms when the pulse was accepted by the tracker. */
  startedAt: number;
};

/** Time the pulse takes to travel the full line. */
export const TRAVEL_MS = 900;
/** A refused pulse stops at this fraction of the line. */
export const REFUSED_STOP = 0.55;
/** How long the target flashes after an accepted pulse arrives. */
export const ARRIVAL_MS = 450;
/** How long a refused pulse lingers (a mark where it stopped). */
export const REFUSED_LINGER_MS = 500;
/** With reduced motion the line is simply highlighted, statically, for this long. */
export const REDUCED_HIGHLIGHT_MS = 1200;

/**
 * Turns `chain.triggered` events into pulses: repeats (same agent, same or older
 * `seq`) are dropped, and the order of arrival is the
 * order of the ids. One tracker lives as long as the page.
 */
export class ChainPulseTracker {
  private readonly lastSeq = new Map<string, number>();
  private nextId = 1;

  accept(event: ChainTriggeredEvent, now: number): ChainPulse | null {
    const seen = this.lastSeq.get(event.agentId) ?? 0;
    if (event.seq <= seen) return null;
    this.lastSeq.set(event.agentId, event.seq);
    return {
      id: this.nextId++,
      originId: event.agentId,
      targetId: event.targetAgentId,
      reaches: event.outcome === "accepted",
      startedAt: now,
    };
  }
}

export type PulseFrame = {
  /** The pulse has finished; the engine drops it. */
  done: boolean;
  /** Position of the moving pulse along the line, 0 (origin) to 1 (target); null when none is drawn. */
  position: number | null;
  /** 0 to 1: how strongly the line itself is highlighted. */
  highlight: number;
  /** 0 to 1: a flash at the target (accepted) when the pulse arrives. */
  arrival: number;
  /** 0 to 1: a mark where a refused pulse stopped. */
  stopMark: number;
};

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const easeInOut = (t: number) => t * t * (3 - 2 * t);

/** What a pulse looks like `now`; with `reduced` it is a brief static highlight, no motion. */
export function pulseFrame(
  pulse: ChainPulse,
  now: number,
  reduced: boolean,
): PulseFrame {
  const elapsed = now - pulse.startedAt;
  if (reduced) {
    const done = elapsed >= REDUCED_HIGHLIGHT_MS;
    return {
      done,
      position: null,
      highlight: done ? 0 : 1,
      arrival: 0,
      stopMark: 0,
    };
  }
  const travel = clamp01(elapsed / TRAVEL_MS);
  const eased = easeInOut(travel);
  const end = pulse.reaches ? 1 : REFUSED_STOP;
  const position = eased * end;
  if (pulse.reaches) {
    const sinceArrival = elapsed - TRAVEL_MS;
    const arrival =
      sinceArrival < 0 ? 0 : 1 - clamp01(sinceArrival / ARRIVAL_MS);
    const done = sinceArrival >= ARRIVAL_MS;
    return {
      done,
      position: travel < 1 ? position : null,
      highlight: done ? 0 : 1 - clamp01((sinceArrival - 150) / ARRIVAL_MS),
      arrival,
      stopMark: 0,
    };
  }
  const sinceStop = elapsed - TRAVEL_MS;
  const done = sinceStop >= REFUSED_LINGER_MS;
  return {
    done,
    position: travel < 1 ? position : null,
    highlight: done ? 0 : 1 - clamp01(sinceStop / REFUSED_LINGER_MS),
    arrival: 0,
    stopMark: sinceStop < 0 ? 0 : 1 - clamp01(sinceStop / REFUSED_LINGER_MS),
  };
}

type Listener = (pulse: ChainPulse) => void;

/** A tiny bus between the data layer (React) and the engine: pulses go in, the engine listens. */
export class PulseFeed {
  private readonly listeners = new Set<Listener>();

  emit(pulse: ChainPulse): void {
    for (const listener of [...this.listeners]) listener(pulse);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}
