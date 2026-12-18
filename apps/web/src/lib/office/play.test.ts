import { describe, expect, it } from "vitest";
import {
  GAMES,
  GAME_IDS,
  Matches,
  NET_CLEAR,
  NET_TOP,
  PAIR_CHANCE,
  bounceFraction,
  netFraction,
  rallyBallHeight,
  pickGame,
  pickPartner,
  playClock,
  playableGames,
  PINGPONG_PERIOD,
  POOL_PERIOD,
  type PlayContext,
} from "./play";
import { ROUTINE_ACTIVITIES, mulberry32 } from "./routine";

const ctx = (
  partner: boolean,
  free: Record<string, number> = {},
): PlayContext => ({
  partner,
  free: (pointId) => free[pointId] ?? 2,
});

describe("which games can be played (CA1, CA5)", () => {
  it("never offers ping-pong or foosball without a partner", () => {
    expect(playableGames(ctx(false)).sort()).toEqual(["console", "pool"]);
    const rng = mulberry32(3);
    for (let i = 0; i < 300; i += 1) {
      const pick = pickGame(rng, ctx(false));
      expect(pick).not.toBeNull();
      expect(["console", "pool"]).toContain(pick?.game);
      expect(pick?.pair).toBe(false);
    }
  });

  it("offers every game when a partner is there, and always pairs the games of two", () => {
    expect(playableGames(ctx(true)).sort()).toEqual([...GAME_IDS].sort());
    const rng = mulberry32(11);
    const seen = new Set<string>();
    for (let i = 0; i < 400; i += 1) {
      const pick = pickGame(rng, ctx(true));
      if (!pick) throw new Error("a game was possible");
      seen.add(pick.game);
      if (GAMES[pick.game].minPlayers === 2) expect(pick.pair).toBe(true);
    }
    expect([...seen].sort()).toEqual([...GAME_IDS].sort());
  });

  it("plays pool and the video game in pairs only part of the time", () => {
    const rng = mulberry32(5);
    let pairs = 0;
    let total = 0;
    for (let i = 0; i < 2000; i += 1) {
      const pick = pickGame(
        rng,
        ctx(true, { "games-pingpong": 0, "games-foosball": 0 }),
      );
      if (!pick) continue;
      total += 1;
      if (pick.pair) pairs += 1;
    }
    expect(pairs / total).toBeGreaterThan(PAIR_CHANCE - 0.07);
    expect(pairs / total).toBeLessThan(PAIR_CHANCE + 0.07);
  });

  it("leaves out a game with no free place and takes only one person when one place is free", () => {
    const full = {
      "games-pingpong": 0,
      "games-foosball": 0,
      "games-pool": 0,
      "games-console": 0,
    };
    expect(playableGames(ctx(true, full))).toEqual([]);
    expect(pickGame(mulberry32(1), ctx(true, full))).toBeNull();
    // One place left at a table of two: a pair game cannot start, a solo one can.
    const one = {
      "games-pingpong": 1,
      "games-foosball": 1,
      "games-pool": 1,
      "games-console": 1,
    };
    expect(playableGames(ctx(true, one)).sort()).toEqual(["console", "pool"]);
    const rng = mulberry32(2);
    for (let i = 0; i < 100; i += 1)
      expect(pickGame(rng, ctx(true, one))?.pair).toBe(false);
  });

  it("picks a partner among the candidates and nobody from an empty list", () => {
    expect(pickPartner(mulberry32(1), [])).toBeNull();
    const rng = mulberry32(9);
    const seen = new Set<string | null>();
    for (let i = 0; i < 100; i += 1)
      seen.add(pickPartner(rng, ["a", "b", "c"]));
    expect([...seen].sort()).toEqual(["a", "b", "c"]);
  });

  it("lasts 30 to 90 seconds, as proposed", () => {
    expect(ROUTINE_ACTIVITIES.play.minS).toBe(30);
    expect(ROUTINE_ACTIVITIES.play.maxS).toBe(90);
  });
});

describe("matches (CA2, CA3)", () => {
  it("starts only when every player is in place, the same instant for both", () => {
    const m = new Matches();
    const match = m.open("pingpong", ["a", "b"]);
    expect(m.of("a")).toBe(match);
    expect(m.roleOf("a")).toBe(0);
    expect(m.roleOf("b")).toBe(1);
    expect(m.arrive("a", 10)).toBe(false);
    expect(match.liveAt).toBeNull();
    expect(m.arrive("b", 14)).toBe(true);
    expect(match.liveAt).toBe(14);
    // Arriving again does not restart it.
    expect(m.arrive("a", 20)).toBe(false);
    expect(match.liveAt).toBe(14);
  });

  it("ends a game of two for whoever stays when the other leaves, so they pick something else", () => {
    for (const game of ["pingpong", "foosball"] as const) {
      const m = new Matches();
      m.open(game, ["a", "b"]);
      m.arrive("a", 1);
      m.arrive("b", 2);
      const out = m.leave("a", 30);
      expect(out?.continues).toBe(false);
      expect(out?.displaced).toEqual(["b"]);
      expect(m.of("b")).toBeUndefined();
      expect(m.size).toBe(0);
    }
  });

  it("lets pool and the video game go on with the one who stays, on the same side of the table", () => {
    for (const game of ["pool", "console"] as const) {
      const m = new Matches();
      const match = m.open(game, ["a", "b"]);
      m.arrive("a", 1);
      m.arrive("b", 2);
      const out = m.leave("a", 30);
      expect(out?.continues).toBe(true);
      expect(out?.displaced).toEqual([]);
      expect(m.of("b")).toBe(match);
      // The side does not change in the middle of the game, so the pose does not jump.
      expect(m.roleOf("b")).toBe(1);
      expect(match.liveAt).toBe(2);
    }
  });

  it("starts at once for the one who stays if they were the last one waited for", () => {
    const m = new Matches();
    const match = m.open("pool", ["a", "b"]);
    m.arrive("b", 5);
    const out = m.leave("a", 9);
    expect(out?.started).toBe(true);
    expect(match.liveAt).toBe(9);
  });

  it("forgets the match when everybody has left, and ignores a stranger", () => {
    const m = new Matches();
    m.open("console", ["a"]);
    expect(m.leave("zed", 1)).toBeNull();
    expect(m.leave("a", 1)?.continues).toBe(false);
    expect(m.size).toBe(0);
  });
});

describe("the clock of a game", () => {
  it("shifts the second side by half a period in the games that take turns", () => {
    expect(
      playClock("pingpong", 1, 3) - playClock("pingpong", 0, 3),
    ).toBeCloseTo(PINGPONG_PERIOD / 2);
    expect(playClock("pool", 1, 3) - playClock("pool", 0, 3)).toBeCloseTo(
      POOL_PERIOD / 2,
    );
    expect(playClock("console", 0, 3)).toBe(3);
  });
});

describe("the flight of the ping-pong ball (CA4)", () => {
  const floor = 0.782;

  it("clears the net, bounces once on the receiver's half and arrives at the paddle", () => {
    for (const [h0, h1] of [
      [0.9, 1.0],
      [1.1, 0.95],
      [0.82, 1.05],
    ] as const) {
      const sNet = 0.5;
      expect(rallyBallHeight(0, sNet, h0, h1, floor)).toBeCloseTo(h0);
      expect(rallyBallHeight(1, sNet, h0, h1, floor)).toBeCloseTo(h1);
      // Over the net: above its top with a margin, never through it.
      expect(rallyBallHeight(sNet, sNet, h0, h1, floor)).toBeGreaterThanOrEqual(
        NET_TOP + NET_CLEAR - 1e-9,
      );
      // The bounce is after the net, on the table.
      const sb = bounceFraction(sNet);
      expect(sb).toBeGreaterThan(sNet);
      expect(sb).toBeLessThan(1);
      expect(rallyBallHeight(sb, sNet, h0, h1, floor)).toBeCloseTo(floor);
      // Never under the table top, and no jump between two close instants.
      let before = rallyBallHeight(0, sNet, h0, h1, floor);
      for (let s = 0.005; s <= 1; s += 0.005) {
        const y = rallyBallHeight(s, sNet, h0, h1, floor);
        expect(y).toBeGreaterThanOrEqual(floor - 1e-9);
        expect(Math.abs(y - before)).toBeLessThan(0.1);
        before = y;
      }
    }
  });

  it("finds the net where the flight crosses it, and keeps it away from the ends", () => {
    expect(netFraction(10, 16, 13)).toBeCloseTo(0.5);
    expect(netFraction(16, 10, 13)).toBeCloseTo(0.5);
    expect(netFraction(10, 16, 11)).toBe(0.25);
    expect(netFraction(10, 16, 15.5)).toBe(0.75);
    expect(netFraction(5, 5, 5)).toBe(0.5);
  });
});
