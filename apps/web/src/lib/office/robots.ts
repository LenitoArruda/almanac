import type { AgentRow } from "@/lib/live-agents";
import { appearanceOf, type Appearance } from "./appearance";
import { peopleOf, personStyleOf, type PersonStyle } from "./people";

/**
 * What the scene needs to draw one agent: pure data, derived from the live rows.
 * The scene draws a person (spec 030); the name is kept from when it was a robot.
 */
export type RobotModel = {
  id: string;
  name: string;
  appearance: Appearance;
  /** Who the person is: derived from the id, so it never changes for an agent. */
  person: PersonStyle;
};

/** One person per agent, in the order of the rows (spec 027, CA1; spec 030). */
export function buildRobots(rows: readonly AgentRow[]): RobotModel[] {
  const people = peopleOf(rows.map(({ agent }) => agent.id));
  return rows.map(({ agent, run }) => ({
    id: agent.id,
    name: agent.name,
    appearance: appearanceOf(run, agent.status),
    person: people.get(agent.id) ?? personStyleOf(agent.id),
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
      before.appearance.key !== robot.appearance.key ||
      before.person.key !== robot.person.key
    ) {
      changed.push(robot);
    }
  }
  const removed = [...previous.keys()].filter((id) => !present.has(id));
  return { added, removed, changed };
}
