import type { ActivityIntent } from "./motion";

/**
 * The phone on the way back to the desk (spec 039), pure: no Three.js and no clock
 * of its own. When a run falls on an agent that is away from its desk (eating,
 * playing, standing anywhere), the person takes the phone out, walks to its own
 * desk looking at it and, on sitting down, puts it away and uses the computer.
 * A person asleep at the desk never takes it: it only wakes up (that is not here,
 * the pose of the state takes over).
 *
 * The decision lives in the motion system, not in `MotionIntent.activity`: the
 * intent is derived from the rows of the agents and cannot know where the person
 * stands. The motion system feeds `stepPhone` with the intent and the position.
 */

/**
 * How long (seconds) the phone stays in hand after the run is over, so a quick
 * sequence of runs on the same agent does not put it away and take it out again
 * at every step (CA5). Past this, the phone is put away and the routine goes on
 * from where the person is (CA6).
 */
export const PHONE_HOLD_S = 2.5;
/** After sitting down the person stays this long (seconds) before a trip of spec 028 (a run that wants the tools). */
export const SIT_DWELL_S = 2.5;

export type PhoneState = {
  /** The phone is in hand, on the way to the desk. */
  carrying: boolean;
  /** The agent had a run at the last step (to see when one falls on it). */
  working: boolean;
  /** Since when (scene seconds) the run is over while the phone is still in hand. */
  idleSince: number | null;
  /** When the person got to the desk with the phone; `null` before. */
  sat: number | null;
};

export const newPhone = (): PhoneState => ({
  carrying: false,
  working: false,
  idleSince: null,
  sat: null,
});

export type PhoneInput = {
  now: number;
  /** What the agent does with its time (`work`: a run is in progress). */
  activity: ActivityIntent;
  /** `prefers-reduced-motion`: no walking and no phone. */
  reduced: boolean;
  /** The person stands at its own desk seat (not walking). */
  atSeat: boolean;
};

/**
 * What happened this step: `take` (a run fell on someone away from the desk: take
 * the phone out and go to the desk), `settle` (got to the desk: put it away),
 * `stow` (the run is over, or the agent was deactivated, while still on the way:
 * put it away and go on with the routine from here).
 */
export type PhoneEvent = "none" | "take" | "settle" | "stow";

/** Advances the phone by one step, in place. */
export function stepPhone(state: PhoneState, input: PhoneInput): PhoneEvent {
  const { now, activity, reduced, atSeat } = input;
  if (reduced) {
    const had = state.carrying;
    state.carrying = false;
    state.working = activity === "work";
    state.idleSince = null;
    state.sat = null;
    return had ? "stow" : "none";
  }
  const wasWorking = state.working;
  state.working = activity === "work";
  if (activity === "work") {
    state.idleSince = null;
    if (state.carrying) {
      if (!atSeat) return "none";
      state.carrying = false;
      state.sat = now;
      return "settle";
    }
    // A run falls on someone away from the desk: it takes the phone out.
    if (!wasWorking && !atSeat) {
      state.carrying = true;
      state.sat = null;
      return "take";
    }
    return "none";
  }
  if (!state.carrying) return "none";
  // Got to the desk after the run was over: it sits and puts the phone away like any other arrival.
  if (atSeat) {
    state.carrying = false;
    state.idleSince = null;
    state.sat = activity === "rotate" ? now : null;
    return activity === "rotate" ? "settle" : "stow";
  }
  // Deactivated: it goes home without the phone. Idle: it waits a moment for the next run.
  if (activity === "rotate") {
    state.idleSince ??= now;
    if (now - state.idleSince < PHONE_HOLD_S) return "none";
  }
  state.carrying = false;
  state.idleSince = null;
  return "stow";
}

/**
 * Whether the person must stay at (or go to) its desk regardless of what the run
 * wants (spec 028): with the phone in hand, and for a moment after sitting down.
 * The trips to the tools and to the manager happen after that.
 */
export function holdsDesk(state: PhoneState, now: number): boolean {
  if (state.carrying) return true;
  return state.sat !== null && now - state.sat < SIT_DWELL_S;
}
