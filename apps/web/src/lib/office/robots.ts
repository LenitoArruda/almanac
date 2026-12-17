import type { AgentRow } from "@/lib/live-agents";
import { appearanceOf, type Appearance } from "./appearance";

/** What the scene needs to draw one robot: pure data, derived from the live rows. */
export type RobotModel = {
  id: string;
  name: string;
  appearance: Appearance;
};

/** One robot per agent, in the order of the rows (spec 027, CA1). */
export function buildRobots(
  rows: readonly AgentRow[],
  now: number,
): RobotModel[] {
  return rows.map(({ agent, run }) => ({
    id: agent.id,
    name: agent.name,
    appearance: appearanceOf(run, agent.status, now),
  }));
}

export type RobotDiff = {
  added: RobotModel[];
  removed: string[];
  /** Same robot, new name or new appearance. */
  changed: RobotModel[];
};

/** What changed between two scenes, so the engine only touches those robots (CA4). */
export function diffRobots(
  previous: ReadonlyMap<string, RobotModel>,
  next: readonly RobotModel[],
): RobotDiff {
  const added: RobotModel[] = [];
  const changed: RobotModel[] = [];
  const present = new Set<string>();
  for (const robot of next) {
    present.add(robot.id);
    const before = previous.get(robot.id);
    if (!before) added.push(robot);
    else if (
      before.name !== robot.name ||
      before.appearance.key !== robot.appearance.key
    ) {
      changed.push(robot);
    }
  }
  const removed = [...previous.keys()].filter((id) => !present.has(id));
  return { added, removed, changed };
}
