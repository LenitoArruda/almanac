import type { AgentRow } from "@/lib/live-agents";
import { appearanceOf } from "./appearance";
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
};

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
    });
  }
  return intents;
}
