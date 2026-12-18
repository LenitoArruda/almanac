import type { Rng } from "./routine";

/**
 * The games of the game room (spec 038), pure: no Three.js and no clock of its
 * own. A game is played at one point of the game room (spec 036), alone or with
 * a partner, and has a shared match record so the two players start together,
 * stop together and look at the same table.
 *
 * The rules of the spec live here: ping-pong and foosball are only ever picked
 * when there is another idle agent to pair with (CA1); pool and the video game
 * take one or two people; a game never takes more people than the point has
 * places (CA5); when one player leaves, the match tells what happens to the one
 * who stays (CA3).
 */

export type GameId = "pingpong" | "foosball" | "pool" | "console";

export type GameDef = {
  /** The activity point of spec 036 where it is played. */
  pointId: string;
  /** How many people it takes at least: 2 means "never played alone". */
  minPlayers: 1 | 2;
  maxPlayers: 1 | 2;
  /** Relative chance in the draw among the games that can be played now. */
  weight: number;
};

export const GAMES: Record<GameId, GameDef> = {
  pingpong: {
    pointId: "games-pingpong",
    minPlayers: 2,
    maxPlayers: 2,
    weight: 3,
  },
  foosball: {
    pointId: "games-foosball",
    minPlayers: 2,
    maxPlayers: 2,
    weight: 2,
  },
  pool: { pointId: "games-pool", minPlayers: 1, maxPlayers: 2, weight: 2 },
  console: {
    pointId: "games-console",
    minPlayers: 1,
    maxPlayers: 2,
    weight: 2,
  },
};

export const GAME_IDS = Object.keys(GAMES) as GameId[];

/** With a partner at hand, pool and the video game are played in pairs this often. */
export const PAIR_CHANCE = 0.6;

export type PlayContext = {
  /** Another idle agent is there to be invited. */
  partner: boolean;
  /** Free places at a point of the game room. */
  free: (pointId: string) => number;
};

/** The games that can be started now: a pair game needs a partner and two free places. */
export function playableGames(ctx: PlayContext): GameId[] {
  return GAME_IDS.filter((id) => {
    const def = GAMES[id];
    const free = ctx.free(def.pointId);
    if (def.minPlayers === 2) return ctx.partner && free >= 2;
    return free >= 1;
  });
}

export type GamePick = { game: GameId; pair: boolean };

/** A game to play, by weight, and whether it is played in pair; `null` when no game is possible. */
export function pickGame(rng: Rng, ctx: PlayContext): GamePick | null {
  const options = playableGames(ctx);
  const total = options.reduce((sum, id) => sum + GAMES[id].weight, 0);
  if (options.length === 0 || total <= 0) return null;
  let roll = rng() * total;
  let game = options[options.length - 1] as GameId;
  for (const id of options) {
    roll -= GAMES[id].weight;
    if (roll < 0) {
      game = id;
      break;
    }
  }
  const def = GAMES[game];
  if (def.minPlayers === 2) return { game, pair: true };
  const canPair =
    def.maxPlayers === 2 && ctx.partner && ctx.free(def.pointId) >= 2;
  return { game, pair: canPair && rng() < PAIR_CHANCE };
}

/** One of the candidates to invite, chosen by the draw; `null` when there is none. */
export function pickPartner(
  rng: Rng,
  candidates: readonly string[],
): string | null {
  if (candidates.length === 0) return null;
  const i = Math.min(
    candidates.length - 1,
    Math.floor(rng() * candidates.length),
  );
  return candidates[i] ?? null;
}

/** A game in progress, or on its way to start. */
export type Match = {
  id: number;
  game: GameId;
  pointId: string;
  /** Who plays; index 0 and 1 are the two sides of the table. */
  players: string[];
  /** The side of the table each player took when the match opened; it does not change when the other leaves. */
  sides: Map<string, 0 | 1>;
  /** Who stands at their place already. */
  arrived: Set<string>;
  /** Scene time when every player was there and the game began; `null` before. */
  liveAt: number | null;
};

/** What happens when a player leaves a match (a run came, the agent was deactivated, a new activity was picked). */
export type Departure = {
  match: Match;
  /** The match goes on (with whoever stays) instead of ending. */
  continues: boolean;
  /** The match starts now: the one who stays was the last one it waited for. */
  started: boolean;
  /** Players left without a game: they must pick something else now (CA3). */
  displaced: string[];
};

/** The matches of the office and who is in each. */
export class Matches {
  private readonly byId = new Map<number, Match>();
  private readonly ofPlayer = new Map<string, Match>();
  private nextId = 1;

  open(game: GameId, players: readonly string[]): Match {
    const match: Match = {
      id: this.nextId++,
      game,
      pointId: GAMES[game].pointId,
      players: [...players],
      sides: new Map(players.map((p, i) => [p, i === 1 ? 1 : 0] as const)),
      arrived: new Set(),
      liveAt: null,
    };
    this.byId.set(match.id, match);
    for (const who of players) this.ofPlayer.set(who, match);
    return match;
  }

  of(who: string): Match | undefined {
    return this.ofPlayer.get(who);
  }

  all(): IterableIterator<Match> {
    return this.byId.values();
  }

  get size(): number {
    return this.byId.size;
  }

  /** A player is at their place. `true` when this makes the match start (every player is there). */
  arrive(who: string, now: number): boolean {
    const match = this.ofPlayer.get(who);
    if (!match || match.liveAt !== null) return false;
    match.arrived.add(who);
    if (match.players.some((p) => !match.arrived.has(p))) return false;
    match.liveAt = now;
    return true;
  }

  /** The role of a player: 0 or 1 for the side of the table. */
  roleOf(who: string): 0 | 1 {
    const match = this.ofPlayer.get(who);
    return match?.sides.get(who) ?? 0;
  }

  /**
   * A player gives up the match. A game that takes two people ends for whoever
   * stays (they are `displaced` and pick another activity); pool and the video
   * game go on with the one left, as practice or a single player.
   */
  leave(who: string, now: number): Departure | null {
    const match = this.ofPlayer.get(who);
    if (!match) return null;
    this.ofPlayer.delete(who);
    match.players = match.players.filter((p) => p !== who);
    match.arrived.delete(who);
    const left = match.players;
    if (left.length === 0) {
      this.byId.delete(match.id);
      return { match, continues: false, started: false, displaced: [] };
    }
    if (left.length >= GAMES[match.game].minPlayers) {
      // The one who stays goes on alone: the match begins as soon as they are all there.
      const started =
        match.liveAt === null && left.every((p) => match.arrived.has(p));
      if (started) match.liveAt = now;
      return { match, continues: true, started, displaced: [] };
    }
    this.byId.delete(match.id);
    for (const p of left) this.ofPlayer.delete(p);
    return { match, continues: false, started: false, displaced: [...left] };
  }

  clear(): void {
    this.byId.clear();
    this.ofPlayer.clear();
  }
}

/** The ball of a rally flies clear of the net: height of the net over the table, plus a margin and the ball's radius. */
export const NET_TOP = 0.91;
export const NET_CLEAR = 0.08;

/**
 * Where the ball crosses the net, as a fraction `s` of its flight from one paddle to
 * the other (the flight is a straight line over the table, the net at its middle).
 * Kept away from the ends so a strange pair of hands cannot make a ball that
 * bounces at the player's feet.
 */
export function netFraction(fromZ: number, toZ: number, netZ: number): number {
  if (Math.abs(toZ - fromZ) < 1e-3) return 0.5;
  return Math.min(0.75, Math.max(0.25, (netZ - fromZ) / (toZ - fromZ)));
}

/** The fraction of the flight where the ball bounces: on the receiver's half, after the net. */
export const bounceFraction = (sNet: number) => sNet + 0.55 * (1 - sNet);

/**
 * Height of the ball at fraction `s` of a flight from a paddle at `h0` to a paddle at
 * `h1`: an arc from the first paddle over the net (never lower than `NET_TOP + NET_CLEAR`
 * where it crosses), down to one bounce on the receiver's half of the table, then up
 * to the second paddle. A pure function of `s`, so it does not depend on the frame rate.
 */
export function rallyBallHeight(
  s: number,
  sNet: number,
  h0: number,
  h1: number,
  floor: number,
): number {
  const hn = NET_TOP + NET_CLEAR;
  const sb = bounceFraction(sNet);
  if (s >= sb) {
    const u = (s - sb) / (1 - sb);
    return floor + Math.max(0, h1 - floor) * u * u;
  }
  // The parabola through the paddle, the point over the net and the bounce.
  const l0 = ((s - sNet) * (s - sb)) / ((0 - sNet) * (0 - sb));
  const l1 = (s * (s - sb)) / (sNet * (sNet - sb));
  const l2 = (s * (s - sNet)) / (sb * (sb - sNet));
  return Math.max(floor, h0 * l0 + hn * l1 + floor * l2);
}

/** One full round of the rally: each player hits once per period, the second half a period later. */
export const PINGPONG_PERIOD = 2.2;
/** A turn at the pool table takes half of this; the other player's turn is the other half. */
export const POOL_PERIOD = 18;
export const FOOSBALL_PERIOD = 6.8;
export const CONSOLE_PERIOD = 12;

export const GAME_PERIOD: Record<GameId, number> = {
  pingpong: PINGPONG_PERIOD,
  foosball: FOOSBALL_PERIOD,
  pool: POOL_PERIOD,
  console: CONSOLE_PERIOD,
};

/**
 * The time a player's pose reads: the shared match time, shifted by half a
 * period for the second side so the two take turns (rally, pool); foosball and
 * the console are not turn based and only get a small shift so the two do not
 * move as mirror images.
 */
export function playClock(
  game: GameId,
  role: 0 | 1,
  matchTime: number,
): number {
  const shift =
    game === "pingpong" || game === "pool"
      ? GAME_PERIOD[game] / 2
      : game === "foosball"
        ? 1.3
        : 2.7;
  return matchTime + (role === 1 ? shift : 0);
}

/** The time a still pose reads (`prefers-reduced-motion`): a ready stance of each game. */
export const STATIC_CLOCK: Record<GameId, number> = {
  pingpong: PINGPONG_PERIOD * 0.4,
  foosball: 0,
  pool: 9.5,
  console: 0,
};
