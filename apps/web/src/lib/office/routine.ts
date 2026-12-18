/**
 * The idle routine of the office (spec 037), pure: no Three.js and no clock of
 * its own. An idle agent (active, no run in progress) takes turns between a few
 * activities: it picks the next one by a weighted draw, never the same one
 * twice in a row, walks to where it happens and stays there for a while (20 to
 * 60 seconds, counted from when it arrives). The draw comes from a generator
 * seeded with the agent's id, so a test replays it exactly and two agents do not
 * move in step.
 *
 * The menu is `ROUTINE_ACTIVITIES`: spec 038 adds "play" as one more entry (and
 * one more case in the motion system), spec 039 does not change the menu. The
 * state machine only knows "choose", "going" and "doing"; what an activity means
 * (which spot, which pose) is the motion system's business.
 */

export type Rng = () => number;

/** A 32-bit hash of a text (FNV-1a), to seed the generator from an id. */
export function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Small seedable generator: the same seed always gives the same sequence in [0, 1). */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What an idle agent can do (spec 038 added "play"). */
export type RoutineActivity = "eat" | "nap" | "play";

export type ActivityDef = {
  /** Relative chance in the draw. */
  weight: number;
  /** How long it lasts once the agent has arrived (seconds). */
  minS: number;
  maxS: number;
};

/** The 20 to 60 second window of the spec, equal weights (open decision 1: to be tuned by the user). */
export const ROUTINE_ACTIVITIES: Record<RoutineActivity, ActivityDef> = {
  eat: { weight: 1, minS: 20, maxS: 60 },
  nap: { weight: 1, minS: 20, maxS: 60 },
  // A match lasts 30 to 90 seconds (spec 038, open decision 2: to be tuned by the user).
  play: { weight: 1.5, minS: 30, maxS: 90 },
};

/** A new routine waits up to this long (seconds) before the first choice, so agents do not leave together. */
export const START_DELAY_MAX_S = 10;
/** A switch that cannot start now (too many people walking) is tried again after this long (seconds). */
export const DEFER_S = 3;
/** With nothing else to do (the kitchen is full), the agent stays on and asks again after this long (seconds). */
export const RETRY_S = 5;
/** At most this many agents walk on the routine at once, so a full office does not jam the corridors. */
export const MAX_ROUTINE_WALKERS = 8;

/**
 * The next activity: a weighted draw among the `available` ones, never `last`.
 * `null` when nothing else is possible (then the agent stays with what it does).
 */
export function pickActivity(
  rng: Rng,
  last: RoutineActivity | null,
  available: readonly RoutineActivity[],
): RoutineActivity | null {
  const candidates = available.filter((a) => a !== last);
  const total = candidates.reduce(
    (sum, a) => sum + ROUTINE_ACTIVITIES[a].weight,
    0,
  );
  if (candidates.length === 0 || total <= 0) return null;
  let roll = rng() * total;
  for (const a of candidates) {
    roll -= ROUTINE_ACTIVITIES[a].weight;
    if (roll < 0) return a;
  }
  return candidates[candidates.length - 1] ?? null;
}

/** How long (seconds) an activity lasts once the agent has arrived. */
export function activityDuration(rng: Rng, activity: RoutineActivity): number {
  const { minS, maxS } = ROUTINE_ACTIVITIES[activity];
  return minS + rng() * (maxS - minS);
}

export type RoutinePhase = "choose" | "going" | "doing";

export type Routine = {
  rng: Rng;
  phase: RoutinePhase;
  /** The activity being walked to or done; `null` until the first choice. */
  activity: RoutineActivity | null;
  /** Scene time the first choice, the end of the activity or the next retry is due. */
  until: number;
};

/** A routine for the agent `id`, to start choosing after a seeded delay. */
export function startRoutine(id: string, now: number, salt = 0): Routine {
  const rng = mulberry32(hashSeed(`${id}#${salt}`));
  return {
    rng,
    phase: "choose",
    activity: null,
    until: now + rng() * START_DELAY_MAX_S,
  };
}

export type RoutineInput = {
  now: number;
  /** The agent stands where its activity happens. */
  arrived: boolean;
  /** The activities that can be done right now (the kitchen has a free place, ...). */
  available: readonly RoutineActivity[];
  /** Another walker may start (the cap of `MAX_ROUTINE_WALKERS` is not reached). */
  canWalk: boolean;
  /** Reduced motion: no waiting, no timeout, the agent stays on what it does. */
  frozen: boolean;
};

/**
 * What happened this step: `chosen` means `routine.activity` is a new activity to
 * walk to (reserve its place, release the old one); `arrived` means the agent is
 * now doing it.
 */
export type RoutineEvent = "none" | "chosen" | "arrived";

/** Advances the routine by one step, in place. */
export function stepRoutine(
  routine: Routine,
  input: RoutineInput,
): RoutineEvent {
  const { now, arrived, available, canWalk, frozen } = input;
  switch (routine.phase) {
    case "choose": {
      if (!frozen && now < routine.until) return "none";
      if (!canWalk && !frozen) {
        routine.until = now + DEFER_S;
        return "none";
      }
      const next = pickActivity(routine.rng, null, available);
      if (!next) {
        routine.until = now + RETRY_S;
        return "none";
      }
      routine.activity = next;
      routine.phase = "going";
      return "chosen";
    }
    case "going": {
      if (!arrived || !routine.activity) return "none";
      routine.phase = "doing";
      routine.until = now + activityDuration(routine.rng, routine.activity);
      return "arrived";
    }
    case "doing": {
      if (frozen || now < routine.until) return "none";
      if (!canWalk) {
        routine.until = now + DEFER_S;
        return "none";
      }
      const next = pickActivity(routine.rng, routine.activity, available);
      if (!next) {
        routine.until = now + RETRY_S;
        return "none";
      }
      routine.activity = next;
      routine.phase = "going";
      return "chosen";
    }
  }
}

/** Where an agent eats: a point of the kitchen (spec 036), with how it is eaten there. */
export type EatSpot = {
  pointId: string;
  /** What the person holds while there. */
  holds: "food" | "cup";
  weight: number;
};

/** Sitting at the table is the usual way to eat; standing at the counter with a drink is the other. */
export const EAT_SPOTS: readonly EatSpot[] = [
  { pointId: "kitchen-dining", holds: "food", weight: 2 },
  { pointId: "kitchen-counter", holds: "cup", weight: 1 },
];

/** One of the eating spots with a free place, by weight; `null` when the kitchen is full. */
export function pickEatSpot(
  rng: Rng,
  free: (pointId: string) => number,
): EatSpot | null {
  const open = EAT_SPOTS.filter((s) => free(s.pointId) > 0);
  const total = open.reduce((sum, s) => sum + s.weight, 0);
  if (open.length === 0 || total <= 0) return null;
  let roll = rng() * total;
  for (const s of open) {
    roll -= s.weight;
    if (roll < 0) return s;
  }
  return open[open.length - 1] ?? null;
}

/**
 * An invitation (spec 038): puts the routine of the invited agent on its way to the
 * game of its partner, whatever it was doing, as if it had picked "play" itself. The
 * way back is the usual one: when the match ends it picks the next activity, never
 * "play" again straight away.
 */
export function inviteToPlay(routine: Routine): void {
  routine.activity = "play";
  routine.phase = "going";
}

/**
 * The match this agent was in ended without it (a partner left, spec 038, CA3): it
 * picks its next activity right now, instead of waiting for its time to run out.
 */
export function endPlay(routine: Routine, now: number): void {
  routine.activity = "play";
  routine.phase = "doing";
  routine.until = now;
}
