import type { AgentRow } from "@/lib/live-agents";
import { appearanceOf, type AppearanceKey } from "./appearance";
import { bubbleOf, type Bubble } from "./speech";
import { isMidRun, stationFor, type StationWish } from "./stations";

/**
 * What the scene needs to move and speak for each robot (spec 028), derived from
 * the live rows. It is a separate channel from `RobotModel` on purpose: the
 * appearance only changes with the state, while the bubble text changes inside
 * a state (a new action in the same "acting" step).
 */
export type MotionIntent = {
  /** Where the state wants the robot to be. */
  station: StationWish;
  /** The robot is between two steps of a run: it may linger where it is before walking home. */
  midRun: boolean;
  bubble: Bubble | null;
  /** What the agent does with its time (spec 037); the activity picked is the motion system's state. */
  activity: ActivityIntent;
};

/**
 * Whether the agent works, passes the time or sleeps (spec 037). The contract is
 * meant to grow without rewriting what is here: spec 038 adds "play" to the menu
 * of the "rotate" routine (`routine.ts`), spec 039 adds a value for the phone on
 * the way back to the desk.
 *
 * - `work`: a run is in progress; the stations of spec 028 decide where it is.
 * - `rotate`: idle (active, no run in progress); it takes turns between the
 *   activities of the routine (eat in the kitchen, nap at its desk).
 * - `sleep`: deactivated; it sleeps at its desk and never enters the routine.
 */
export type ActivityIntent = "work" | "rotate" | "sleep";

export function activityOf(key: AppearanceKey): ActivityIntent {
  if (key === "idle") return "rotate";
  if (key === "asleep") return "sleep";
  return "work";
}

export function buildMotion(
  rows: readonly AgentRow[],
): Map<string, MotionIntent> {
  const intents = new Map<string, MotionIntent>();
  for (const { agent, run } of rows) {
    const key = appearanceOf(run, agent.status).key;
    intents.set(agent.id, {
      station: stationFor(key),
      midRun: isMidRun(key),
      bubble: bubbleOf(run, agent.status),
      activity: activityOf(key),
    });
  }
  return intents;
}
