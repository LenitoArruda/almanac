import { describe, expect, it } from "vitest";
import { buildLayout } from "../layout";
import type { MotionIntent } from "../motion";
import { GAMES, type GameId } from "../play";
import { MotionSystem } from "./motion-system";
import type { PersonRig } from "./person-rig";

/** What the motion system reads and writes of a rig; the real one needs WebGL and the people files. */
function fakeRig(): PersonRig {
  const rig = {
    root: {
      position: {
        x: 0,
        y: 0,
        z: 0,
        set(x: number, y: number, z: number) {
          this.x = x;
          this.y = y;
          this.z = z;
        },
      },
    },
    isLeaving: false,
    heading: 0,
    moving: false,
    steered: false,
    reduced: false,
    gesture: "none",
    emphasis: 0,
    activity: "none",
    holding: "none",
    posture: "auto",
    playClock: null as number | null,
  };
  return rig as unknown as PersonRig;
}

const intent = (activity: MotionIntent["activity"]): MotionIntent => ({
  station: "desk",
  midRun: false,
  bubble: null,
  activity,
});

type Office = {
  motion: MotionSystem;
  rigs: Map<string, PersonRig>;
  intents: Map<string, MotionIntent>;
  layout: ReturnType<typeof buildLayout>;
  time: number;
  run: (seconds: number) => void;
};

function office(
  ids: string[],
  activity: MotionIntent["activity"] = "rotate",
): Office {
  const layout = buildLayout(ids.length);
  const rigs = new Map(ids.map((id) => [id, fakeRig()] as const));
  const motion = new MotionSystem(rigs, document.createElement("div"), (id) =>
    ids.indexOf(id),
  );
  motion.setLayout(layout);
  const intents = new Map(ids.map((id) => [id, intent(activity)] as const));
  motion.setIntents(intents);
  const o: Office = {
    motion,
    rigs,
    intents,
    layout,
    time: 0,
    run(seconds) {
      for (let i = 0; i < seconds * 30; i += 1) {
        o.time += 1 / 30;
        motion.step(1 / 30, o.time);
      }
    },
  };
  return o;
}

const GAME_ACTIVITIES = new Set<string>(Object.keys(GAMES));
const inGame = (o: Office, id: string) =>
  GAME_ACTIVITIES.has(String(o.rigs.get(id)?.activity));

/** Runs until some match is live with `n` players, or fails after `limit` seconds. */
function untilLive(o: Office, players: number, limit = 900, game?: GameId) {
  for (let t = 0; t < limit; t += 1) {
    o.run(1);
    for (const match of o.motion.matches.all()) {
      if (
        match.liveAt !== null &&
        match.players.length === players &&
        (!game || match.game === game)
      )
        return match;
    }
  }
  throw new Error(`no live match of ${players}`);
}

describe("the games of the idle routine (spec 038)", () => {
  it("never plays ping-pong or foosball alone, and plays pool or the video game alone (CA1)", () => {
    const o = office(["solo"]);
    const seen = new Set<string>();
    for (let t = 0; t < 1500; t += 1) {
      o.run(1);
      for (const match of o.motion.matches.all()) {
        seen.add(match.game);
        expect(match.players).toEqual(["solo"]);
      }
    }
    expect(seen.size).toBeGreaterThan(0);
    for (const game of seen) expect(["pool", "console"]).toContain(game);
  });

  it("calls a second idle agent to a game of two: both end up in place, facing each other, in step (CA2)", () => {
    const o = office(["a", "b", "c", "d"]);
    const match = untilLive(o, 2, 1500, "pingpong");
    const [p0, p1] = match.players.map((id) => o.rigs.get(id));
    expect(match.game).toBe("pingpong");
    for (const id of match.players) expect(inGame(o, id)).toBe(true);
    // Opposite sides of the table, looking at each other (headings differ by half a turn).
    expect(Math.cos(p0!.heading - p1!.heading)).toBeLessThan(-0.99);
    expect(p0!.root.position.z).not.toBeCloseTo(p1!.root.position.z, 1);
    // The same match time on both sides, the second one half a rally later.
    expect(p0!.playClock).not.toBeNull();
    expect(Math.abs((p1!.playClock ?? 0) - (p0!.playClock ?? 0))).toBeCloseTo(
      1.1,
      5,
    );
    // The two places are different places of the table.
    const spots = [...o.motion.matches.all()].filter(
      (m) => m.pointId === GAMES.pingpong.pointId,
    );
    expect(spots).toHaveLength(1);
  });

  it("ends the match for both at the same moment and then lets each pick something else", () => {
    const o = office(["a", "b", "c", "d"]);
    const match = untilLive(o, 2, 1500, "pingpong");
    const [x, y] = match.players;
    const start = match.liveAt ?? 0;
    for (let t = 0; t < 120; t += 1) {
      o.run(1);
      if (
        o.motion.matches.of(x!) !== match &&
        o.motion.matches.of(y!) !== match
      )
        break;
    }
    const duration = o.time - start;
    expect(duration).toBeGreaterThan(29);
    expect(duration).toBeLessThan(95);
    expect(o.motion.matches.of(x!)).not.toBe(match);
    expect(o.motion.matches.of(y!)).not.toBe(match);
  });

  it("sends the one who gets a run back to its post, and the partner moves on to something else (CA3)", () => {
    const o = office(["a", "b", "c", "d"]);
    const match = untilLive(o, 2, 1500, "pingpong");
    const [leaver, stayer] = match.players as [string, string];
    o.intents.set(leaver, intent("work"));
    o.motion.setIntents(o.intents);
    o.run(0.2);
    expect(o.motion.matches.of(leaver)).toBeUndefined();
    expect(o.rigs.get(leaver)?.activity).toBe("none");
    expect(o.rigs.get(leaver)?.playClock).toBeNull();
    // The partner is not left standing at the table: it picks another activity within a few seconds.
    o.run(8);
    expect(o.motion.matches.of(stayer)).toBeUndefined();
    expect(o.rigs.get(stayer)?.activity).not.toBe("pingpong");
    expect(o.rigs.get(stayer)?.playClock).toBeNull();
  });

  it("lets pool and the video game go on when one player leaves (CA3)", () => {
    const o = office(["a", "b", "c", "d"]);
    let pair = null;
    for (let t = 0; t < 2000 && !pair; t += 1) {
      o.run(1);
      for (const match of o.motion.matches.all())
        if (
          match.liveAt !== null &&
          match.players.length === 2 &&
          GAMES[match.game].minPlayers === 1
        )
          pair = match;
    }
    if (!pair) throw new Error("no pair of pool or console");
    const [leaver, stayer] = pair.players as [string, string];
    o.intents.set(leaver, intent("sleep"));
    o.motion.setIntents(o.intents);
    o.run(0.2);
    expect(o.motion.matches.of(stayer)).toBe(pair);
    expect(pair.players).toEqual([stayer]);
    expect(inGame(o, stayer)).toBe(true);
  });

  it("never seats two people at the same place, and never exceeds the places of a game (CA5)", () => {
    const ids = Array.from({ length: 12 }, (_, i) => `agent-${i}`);
    const o = office(ids);
    for (let t = 0; t < 600; t += 1) {
      o.run(1);
      const taken = new Map<string, string>();
      for (const id of ids) {
        const rig = o.rigs.get(id)!;
        if (!inGame(o, id) || rig.moving) continue;
        const key = `${rig.root.position.x.toFixed(2)},${rig.root.position.z.toFixed(2)}`;
        expect(
          taken.get(key),
          `${id} and ${taken.get(key)} at ${key}`,
        ).toBeUndefined();
        taken.set(key, id);
      }
      const perPoint = new Set<string>();
      for (const match of o.motion.matches.all()) {
        expect(match.players.length).toBeLessThanOrEqual(
          GAMES[match.game].maxPlayers,
        );
        expect(match.players.length).toBeGreaterThan(0);
        // One match per table: two games never share a cue, a pad or a ball.
        expect(
          perPoint.has(match.pointId),
          `two matches at ${match.pointId}`,
        ).toBe(false);
        perPoint.add(match.pointId);
      }
    }
  });

  it("keeps the players still, on a held pose, with reduced motion (CA7)", () => {
    const o = office(Array.from({ length: 10 }, (_, i) => `r${i}`));
    o.motion.setReduced(true);
    let live = null;
    for (let t = 0; t < 600 && !live; t += 1) {
      o.run(1);
      for (const match of o.motion.matches.all())
        if (match.liveAt !== null) live = match;
    }
    if (!live) throw new Error("no match with reduced motion");
    const clocks = live.players.map((id) => o.rigs.get(id)?.playClock);
    const at = live.players.map((id) => ({ ...o.rigs.get(id)!.root.position }));
    o.run(5);
    expect(live.players.map((id) => o.rigs.get(id)?.playClock)).toEqual(clocks);
    expect(
      live.players.map((id) => ({ ...o.rigs.get(id)!.root.position })),
    ).toEqual(at);
    for (const id of live.players) expect(o.rigs.get(id)?.moving).toBe(false);
  });

  it("gives every place back when an agent is removed in the middle of a game", () => {
    const o = office(["a", "b", "c", "d"]);
    const match = untilLive(o, 2, 1500, "pingpong");
    const [gone] = match.players as [string, string];
    o.motion.forget(gone);
    expect(o.motion.matches.of(gone)).toBeUndefined();
  });
});
