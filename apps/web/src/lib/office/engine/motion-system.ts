import type { Camera } from "three";
import {
  claimSpot,
  freeSpots,
  pointById,
  releaseSpots,
  type ActivitySpot,
  type Occupancy,
} from "../activities";
import type { OfficeLayout } from "../layout";
import type { MotionIntent } from "../motion";
import {
  GAMES,
  Matches,
  STATIC_CLOCK,
  pickGame,
  pickPartner,
  playClock,
  playableGames,
  type Match,
} from "../play";
import {
  EAT_SPOTS,
  MAX_ROUTINE_WALKERS,
  START_DELAY_MAX_S,
  activityDuration,
  endPlay,
  inviteToPlay,
  pickEatSpot,
  startRoutine,
  stepRoutine,
  type Routine,
  type RoutineActivity,
} from "../routine";
import {
  REDUCED_EMPHASIS_SECONDS,
  MAX_ACTIVE_TRIPS,
  SPOT_WAIT_SECONDS,
  planTrip,
  startErrand,
  stepErrand,
  tripSpeed,
  TripQueue,
  type Errand,
  type Trip,
} from "../chain-walk";
import {
  advance,
  buildGraph,
  retarget,
  routeLength,
  walkerAt,
  walkerFree,
  WALK_SPEED,
  type RouteGraph,
  type Walker,
} from "../routing";
import { holdsDesk, newPhone, stepPhone, type PhoneState } from "../phone";
import { assignSpots, settleStation, type StationWish } from "../stations";
import { SpeechBubbles } from "./speech-bubble";
import type { PersonRig } from "./person-rig";

/** What the system remembers about one robot; the rig itself can be rebuilt (quality change). */
type Mover = {
  rig: PersonRig;
  walker: Walker;
  /** The station the robot is at, or walking to. */
  station: StationWish;
  /** Since when (scene seconds) it has wanted what it wants now. */
  wishSince: number;
  wish: StationWish;
  /** The graph node it is walking to. */
  goal: number;
  /** The spot of its station, once it has one. */
  spot: number | null;
  /** The chain trip being walked now (spec 034), if any. */
  errand: Errand | null;
  /** Pace in scene units per second; faster on long chain trips. */
  speed: number;
  /** The errand just ended: the walk home is brisk too. */
  hurry: boolean;
  /** The idle routine (spec 037), while the agent is idle; `null` when it works or is deactivated. */
  routine: Routine | null;
  /** The place of the kitchen the routine reserved for eating, with what is held there. */
  place: { spot: ActivitySpot; holds: "food" | "cup" } | null;
  /** The place of the game room the routine reserved for playing (spec 038); the match itself is in `matches`. */
  game: ActivitySpot | null;
};

/** The menus of the routine by what is possible now: napping always, eating and playing when there is room. */
const MENUS: readonly (readonly RoutineActivity[])[] = [
  ["nap"],
  ["nap", "eat"],
  ["nap", "play"],
  ["nap", "eat", "play"],
];

const SHARED = ["tools", "manager"] as const;

/**
 * Moves the robots between the desk, the tools station and the manager desk and
 * keeps their speech bubbles (spec 028). The decisions come from pure modules
 * (`stations`, `routing`, `speech`); this class only connects them to the rigs
 * and to the clock. Without motion (`prefers-reduced-motion`) every robot stays
 * at its desk and only the state indicator and the bubble change.
 */
export class MotionSystem {
  readonly bubbles: SpeechBubbles;
  private graph: RouteGraph | null = null;
  private layout: OfficeLayout | null = null;
  private intents: ReadonlyMap<string, MotionIntent> = new Map();
  private readonly movers = new Map<string, Mover>();
  private spots: Record<"tools" | "manager", Map<string, number>> = {
    tools: new Map(),
    manager: new Map(),
  };
  /** Who holds which place of the kitchen and the game room (spec 036), for the routine (spec 037). */
  private occupancy: Occupancy = new Map();
  /** The games being played in the game room (spec 038); the engine draws their props from it. */
  readonly matches = new Matches();
  /** The phone on the way back to the desk, per person (spec 039). */
  private readonly phones = new Map<string, PhoneState>();
  private reduced = false;
  private dirty = true;
  private clock = 0;
  /** Chain triggers waiting for their origin to be free (spec 034). */
  private readonly trips = new TripQueue();
  /** Reduced motion: who is highlighted, until when (scene seconds). */
  private readonly emphasis = new Map<string, number>();

  constructor(
    private readonly rigs: ReadonlyMap<string, PersonRig>,
    labels: HTMLElement,
    private readonly deskSeat: (id: string) => number | undefined,
  ) {
    this.bubbles = new SpeechBubbles(labels);
  }

  setLayout(layout: OfficeLayout): void {
    this.layout = layout;
    this.graph = buildGraph(layout);
    // The office was rebuilt: spots changed, and every robot is off the old network.
    this.spots = { tools: new Map(), manager: new Map() };
    // The places of the activities changed too: every routine starts over from where its agent is.
    this.occupancy = new Map();
    this.matches.clear();
    this.phones.clear();
    for (const mover of this.movers.values()) {
      mover.rig.phone = false;
      mover.routine = null;
      mover.place = null;
      mover.game = null;
      this.clearActivity(mover.rig);
      const w = mover.walker;
      mover.walker = walkerFree(w.x, w.z, w.heading);
      mover.goal = -1;
      mover.spot = null;
      mover.errand = null;
      mover.rig.gesture = "none";
    }
    this.trips.clear();
    this.dirty = true;
  }

  /**
   * A chain trigger (spec 034): the person of the origin walks to the target and
   * back, or, with reduced motion, both are only highlighted for a moment.
   */
  walkTrip(trip: Trip): void {
    if (trip.originId === trip.targetId) return;
    if (this.reduced) {
      const until = this.clock + REDUCED_EMPHASIS_SECONDS;
      for (const id of [trip.originId, trip.targetId]) {
        if (this.movers.has(id)) this.emphasis.set(id, until);
      }
      return;
    }
    this.trips.push({ ...trip, at: this.clock });
  }

  setIntents(intents: ReadonlyMap<string, MotionIntent>): void {
    this.intents = intents;
    for (const [id, intent] of intents) {
      if (this.rigs.has(id)) this.bubbles.set(id, intent.bubble);
    }
    this.dirty = true;
  }

  setReduced(reduced: boolean): void {
    if (reduced === this.reduced) return;
    this.reduced = reduced;
    for (const [id, mover] of this.movers) {
      mover.rig.reduced = reduced;
      if (reduced) this.snapToDesk(id, mover);
    }
    if (reduced) this.trips.clear();
    else {
      // Nobody leaves all at once when the routine picks up again.
      for (const mover of this.movers.values()) {
        const routine = mover.routine;
        if (routine && routine.phase !== "going")
          routine.until = this.clock + routine.rng() * START_DELAY_MAX_S;
      }
    }
    this.dirty = true;
  }

  /** The robot is gone (removed agent): no trip and no bubble left behind. */
  forget(id: string): void {
    const mover = this.movers.get(id);
    if (mover) {
      mover.rig.moving = false;
      mover.rig.steered = false;
      mover.rig.gesture = "none";
      mover.rig.emphasis = 0;
    }
    this.trips.forget(id);
    this.emphasis.delete(id);
    this.phones.delete(id);
    if (mover) mover.rig.phone = false;
    if (mover) this.clearActivity(mover.rig);
    if (mover) this.leaveGame(id, mover);
    releaseSpots(this.occupancy, id);
    this.movers.delete(id);
    for (const kind of SHARED) this.spots[kind].delete(id);
    this.bubbles.remove(id);
  }

  step(dt: number, time: number): void {
    const graph = this.graph;
    const layout = this.layout;
    if (!graph || !layout) return;
    this.clock = time;
    this.sync(time);
    this.runPhones(graph, time);
    this.settle(time);
    this.runRoutines(graph, layout, time);
    this.animateGames(time);
    this.runErrands(graph, time);
    this.showPhones();
    if (this.dirty) this.plan(graph, layout);
    for (const mover of this.movers.values()) {
      const w = mover.walker;
      if (this.reduced) {
        // No walking: the person simply appears where its activity is (spec 037, CA7).
        mover.rig.moving = false;
        this.placeAtGoal(graph, mover);
        mover.rig.heading = this.restHeading(mover, layout);
        continue;
      }
      const moved = advance(graph, w, mover.speed * dt);
      if (!moved && w.route.length === 0 && !mover.errand)
        mover.speed = WALK_SPEED;
      mover.rig.root.position.set(w.x, 0, w.z);
      mover.rig.moving = moved;
      mover.rig.heading = moved
        ? w.heading
        : (this.errandHeading(mover) ?? this.restHeading(mover, layout));
    }
  }

  placeBubbles(
    camera: Camera,
    width: number,
    height: number,
    scale: number,
  ): void {
    this.bubbles.update(this.rigs, camera, width, height, scale);
  }

  dispose(): void {
    this.bubbles.dispose();
    this.movers.clear();
  }

  // ---- internals ----------------------------------------------------------

  /** Creates a mover for each new rig and replaces the ones whose rig was rebuilt. */
  private sync(time: number): void {
    const graph = this.graph;
    if (!graph) return;
    for (const [id, rig] of this.rigs) {
      if (rig.isLeaving) continue;
      const known = this.movers.get(id);
      if (known?.rig === rig) continue;
      if (known) {
        // The rig was rebuilt (quality change): the robot stays where it was, doing what it did.
        const old = known.rig;
        known.rig = rig;
        rig.activity = old.activity;
        rig.holding = old.holding;
        rig.playClock = old.playClock;
        rig.posture = old.posture;
        rig.phone = old.phone;
        rig.steered = true;
        rig.reduced = this.reduced;
        rig.heading = known.walker.heading;
        rig.root.position.set(known.walker.x, 0, known.walker.z);
        continue;
      }
      const slot = this.deskSeat(id);
      const seat = slot === undefined ? undefined : graph.seats[slot];
      if (seat === undefined) continue;
      rig.steered = true;
      rig.reduced = this.reduced;
      const walker = walkerAt(graph, seat, 0);
      rig.root.position.set(walker.x, 0, walker.z);
      rig.heading = 0;
      this.movers.set(id, {
        rig,
        walker,
        station: "desk",
        wish: "desk",
        wishSince: time,
        goal: seat,
        spot: null,
        errand: null,
        speed: WALK_SPEED,
        hurry: false,
        routine: null,
        place: null,
        game: null,
      });
      this.bubbles.set(id, this.intents.get(id)?.bubble ?? null);
      this.dirty = true;
    }
    for (const [id, mover] of [...this.movers]) {
      if (this.rigs.get(id) !== mover.rig || mover.rig.isLeaving)
        this.forget(id);
    }
  }

  /** Decides, for each robot, whether its station changes (with the linger before going home). */
  private settle(time: number): void {
    for (const [id, mover] of this.movers) {
      const intent = this.intents.get(id);
      // With the phone in hand (and a moment after sitting) the way to the desk comes first (spec 039).
      const phone = this.phones.get(id);
      const wish: StationWish =
        this.reduced || !intent || (phone && holdsDesk(phone, time))
          ? "desk"
          : intent.station;
      if (wish !== mover.wish) {
        mover.wish = wish;
        mover.wishSince = time;
      }
      const station = settleStation({
        current: mover.station,
        wish,
        wishSince: mover.wishSince,
        now: time,
        midRun: intent?.midRun ?? false,
      });
      if (station !== mover.station) {
        mover.station = station;
        this.dirty = true;
      }
    }
  }

  /** Hands out spots and points every robot whose goal changed at its new one. */
  private plan(graph: RouteGraph, layout: OfficeLayout): void {
    this.dirty = false;
    for (const kind of SHARED) {
      const wanting = [...this.movers]
        .filter(([, m]) => m.station === kind)
        .map(([id]) => id);
      this.spots[kind] = assignSpots(
        this.spots[kind],
        wanting,
        layout.service[kind].slots.length,
      );
    }
    for (const [id, mover] of this.movers) {
      let goal: number | undefined;
      mover.spot = null;
      if (mover.errand) goal = mover.errand.plan.stop;
      else if (mover.station === "desk")
        goal = this.routineGoal(graph, id, mover);
      else {
        const spot = this.spots[mover.station].get(id);
        if (spot !== undefined) {
          mover.spot = spot;
          goal = graph.spots[mover.station][spot];
        }
        // No free spot: it waits at its desk until one frees up (CA3).
      }
      if (goal === undefined) {
        const slot = this.deskSeat(id);
        goal = slot === undefined ? undefined : graph.seats[slot];
      }
      if (goal === undefined || goal === mover.goal) continue;
      mover.goal = goal;
      if (mover.hurry) {
        mover.hurry = false;
        const from = mover.walker.at ?? mover.walker.last;
        if (from !== null)
          mover.speed = tripSpeed(routeLength(graph, from, goal));
      }
      retarget(graph, mover.walker, goal);
    }
  }

  private snapToDesk(id: string, mover: Mover): void {
    const graph = this.graph;
    if (!graph) return;
    const slot = this.deskSeat(id);
    const seat = slot === undefined ? undefined : graph.seats[slot];
    if (seat === undefined) return;
    mover.walker = walkerAt(graph, seat, 0);
    mover.rig.root.position.set(mover.walker.x, 0, mover.walker.z);
    mover.rig.heading = 0;
    mover.rig.moving = false;
    mover.station = "desk";
    mover.goal = seat;
    mover.spot = null;
    mover.errand = null;
    mover.rig.gesture = "none";
    mover.rig.phone = false;
    this.phones.delete(id);
  }

  /** Reduced motion: the person is put at its goal without walking there. */
  private placeAtGoal(graph: RouteGraph, mover: Mover): void {
    const w = mover.walker;
    const p = graph.points[mover.goal];
    if (!p || (w.at === mover.goal && w.route.length === 0)) return;
    mover.walker = walkerAt(graph, mover.goal, w.heading);
    mover.rig.root.position.set(p.x, 0, p.z);
  }

  // ---- the idle routine (spec 037) ------------------------------------------

  private clearActivity(rig: PersonRig): void {
    rig.activity = "none";
    rig.holding = "none";
    rig.posture = "auto";
    rig.playClock = null;
  }

  /** The routine ends (a run arrived, the agent was deactivated): the place and what is held are given up. */
  private endRoutine(id: string, mover: Mover): void {
    mover.routine = null;
    mover.place = null;
    this.leaveGame(id, mover);
    releaseSpots(this.occupancy, id);
    this.clearActivity(mover.rig);
    this.dirty = true;
  }

  /** The node of the activity being done or walked to: the kitchen place for eating, the own seat for napping. */
  private routineGoal(
    graph: RouteGraph,
    id: string,
    mover: Mover,
  ): number | undefined {
    const routine = mover.routine;
    if (!routine || routine.phase === "choose" || !routine.activity)
      return undefined;
    if (routine.activity === "play" && mover.game)
      return graph.activitySpots[mover.game.id];
    if (routine.activity === "eat" && mover.place)
      return graph.activitySpots[mover.place.spot.id];
    const slot = this.deskSeat(id);
    return slot === undefined ? undefined : graph.seats[slot];
  }

  /** Whether some place of the kitchen is free for a meal. */
  private canEat(layout: OfficeLayout): boolean {
    return EAT_SPOTS.some((s) => {
      const point = pointById(layout.activities, s.pointId);
      return point !== undefined && freeSpots(this.occupancy, point) > 0;
    });
  }

  /**
   * Runs the routine of every idle agent: starts it, ends it when a run comes (it
   * goes back to its post as in spec 028), reserves the place of what it picked and
   * puts the person in the pose when it arrives.
   */
  private runRoutines(
    graph: RouteGraph,
    layout: OfficeLayout,
    time: number,
  ): void {
    let walking = 0;
    // Who could be invited to a game: idle, on the routine, free of a chain trip and of any match (spec 038).
    let eligible = 0;
    for (const [id, m] of this.movers) {
      if (m.routine?.phase === "going") walking += 1;
      if (this.canBeInvited(id, m)) eligible += 1;
    }
    for (const [id, mover] of this.movers) {
      if (this.intents.get(id)?.activity !== "rotate") {
        if (mover.routine) this.endRoutine(id, mover);
        continue;
      }
      // Phone in hand: it is on the way to its desk, and the routine goes on from where it is once the phone is away (spec 039).
      if (!mover.routine && this.phones.get(id)?.carrying) continue;
      const routine = (mover.routine ??= startRoutine(id, time));
      if (mover.errand) {
        // A chain trip comes first: it stands up and walks, then goes back to what it did.
        if (routine.phase === "doing") {
          // A game is given up for the trip (the partner picks something else); it goes back to nap.
          if (routine.activity === "play") {
            this.leaveGame(id, mover);
            routine.activity = "nap";
          }
          routine.phase = "going";
          this.clearActivity(mover.rig);
        }
        continue;
      }
      const goal = this.routineGoal(graph, id, mover);
      const w = mover.walker;
      const arrived =
        routine.phase === "going" &&
        goal !== undefined &&
        w.route.length === 0 &&
        w.at === goal;
      const event = stepRoutine(routine, {
        now: time,
        arrived,
        available: this.menuFor(id, layout, eligible, walking),
        canWalk: walking < MAX_ROUTINE_WALKERS,
        frozen: this.reduced,
      });
      if (event === "chosen") {
        walking += 1;
        this.startActivity(id, mover, layout, routine);
      } else if (event === "arrived") {
        walking -= 1;
        this.arriveAtActivity(mover, routine);
        this.arrivePlay(id, mover, routine, time);
      }
    }
  }

  /** The routine picked something new: stand up, give the old place back and reserve the new one. */
  private startActivity(
    id: string,
    mover: Mover,
    layout: OfficeLayout,
    routine: Routine,
  ): void {
    this.leaveGame(id, mover);
    releaseSpots(this.occupancy, id);
    mover.place = null;
    this.clearActivity(mover.rig);
    if (routine.activity === "play") this.startPlay(id, mover, layout, routine);
    if (routine.activity === "eat") {
      const eat = pickEatSpot(routine.rng, (pointId) => {
        const point = pointById(layout.activities, pointId);
        return point ? freeSpots(this.occupancy, point) : 0;
      });
      const point = eat ? pointById(layout.activities, eat.pointId) : undefined;
      const spot = eat && point ? claimSpot(this.occupancy, point, id) : null;
      if (eat && spot) mover.place = { spot, holds: eat.holds };
      // Taken between the check and now: it naps instead (it is always possible).
      else routine.activity = "nap";
    }
    this.dirty = true;
  }

  /** The person got where its activity is: sits or stands there, and picks up what it holds. */
  private arriveAtActivity(mover: Mover, routine: Routine): void {
    const rig = mover.rig;
    if (routine.activity === "nap") {
      rig.posture = "auto";
      rig.activity = "nap";
      rig.holding = "none";
    } else if (routine.activity === "eat" && mover.place) {
      const sits = mover.place.spot.posture === "sit";
      rig.posture = sits ? "sit" : "stand";
      rig.activity = sits ? "eat" : "sip";
      rig.holding = mover.place.holds;
    }
  }

  // ---- the game room (spec 038) ---------------------------------------------

  /** Free places at a point of the game room, by its id. */
  private freeAt(layout: OfficeLayout, pointId: string): number {
    const point = pointById(layout.activities, pointId);
    return point ? freeSpots(this.occupancy, point) : 0;
  }

  /**
   * Free places for a new match: a table that already hosts a match is taken (one match
   * per table, so two games never fight over the same cue, pad or ball), even if a
   * place is left on the sofa.
   */
  private freeForMatch(layout: OfficeLayout, pointId: string): number {
    for (const match of this.matches.all())
      if (match.pointId === pointId) return 0;
    return this.freeAt(layout, pointId);
  }

  /** An idle agent that can be called to a game: on the routine, no chain trip, in no match. */
  private canBeInvited(id: string, mover: Mover): boolean {
    return (
      this.intents.get(id)?.activity === "rotate" &&
      mover.routine !== null &&
      !mover.errand &&
      !this.matches.of(id)
    );
  }

  /** The activities `id` may pick now: eating needs a free place, playing needs a game it can start. */
  private menuFor(
    id: string,
    layout: OfficeLayout,
    eligible: number,
    walking: number,
  ): readonly RoutineActivity[] {
    const self = this.movers.get(id);
    const others = eligible - (self && this.canBeInvited(id, self) ? 1 : 0);
    // The one invited walks too: no pair game when the corridors are already full.
    const partner = others > 0 && walking + 1 < MAX_ROUTINE_WALKERS;
    const play =
      playableGames({
        partner,
        free: (pointId) => this.freeForMatch(layout, pointId),
      }).length > 0;
    return MENUS[(this.canEat(layout) ? 1 : 0) + (play ? 2 : 0)] ?? MENUS[0]!;
  }

  /**
   * The routine picked "play": choose a game, reserve the place (and, for a pair,
   * invite another idle agent, who drops what it does and walks to the game),
   * and open the match. Nothing possible any more: it naps (always possible).
   */
  private startPlay(
    id: string,
    mover: Mover,
    layout: OfficeLayout,
    routine: Routine,
  ): void {
    const candidates: string[] = [];
    let walking = 0;
    for (const [other, m] of this.movers) {
      if (m.routine?.phase === "going") walking += 1;
      if (other !== id && this.canBeInvited(other, m)) candidates.push(other);
    }
    const pick = pickGame(routine.rng, {
      partner: candidates.length > 0 && walking + 1 < MAX_ROUTINE_WALKERS,
      free: (pointId) => this.freeForMatch(layout, pointId),
    });
    const point = pick
      ? pointById(layout.activities, GAMES[pick.game].pointId)
      : undefined;
    const spot = point ? claimSpot(this.occupancy, point, id) : null;
    if (!pick || !point || !spot) {
      releaseSpots(this.occupancy, id);
      routine.activity = "nap";
      return;
    }
    const partnerId = pick.pair ? pickPartner(routine.rng, candidates) : null;
    const partner = partnerId ? this.movers.get(partnerId) : undefined;
    mover.game = spot;
    let paired = false;
    if (partner && partnerId && partner.routine) {
      // The invitation: it leaves the kitchen or its nap, gets up and walks to the other side of the table.
      this.leaveGame(partnerId, partner);
      releaseSpots(this.occupancy, partnerId);
      const partnerSpot = claimSpot(this.occupancy, point, partnerId);
      if (partnerSpot) {
        partner.place = null;
        partner.game = partnerSpot;
        this.clearActivity(partner.rig);
        inviteToPlay(partner.routine);
        this.matches.open(pick.game, [id, partnerId]);
        paired = true;
      }
    }
    if (!paired && GAMES[pick.game].minPlayers === 2) {
      // A game of two is not played alone: nobody to call any more, so it naps.
      releaseSpots(this.occupancy, id);
      mover.game = null;
      routine.activity = "nap";
    } else if (!paired) {
      this.matches.open(pick.game, [id]);
    }
    this.dirty = true;
  }

  /** The person got to its place of the game: it waits there for the partner and the match starts when both are in place. */
  private arrivePlay(
    id: string,
    mover: Mover,
    routine: Routine,
    time: number,
  ): void {
    if (routine.activity !== "play" || !mover.game) return;
    mover.rig.posture = mover.game.posture === "sit" ? "sit" : "stand";
    mover.rig.activity = "none";
    mover.rig.holding = "none";
    if (!this.matches.arrive(id, time)) return;
    const match = this.matches.of(id);
    if (match) this.beginMatch(match, time);
  }

  /**
   * Every player is in place: the game starts, the same instant for all. A match of
   * two ends for both at once (one draw of 30 to 90 s), so the pair never splits
   * by chance; a lone player keeps the time its own routine drew.
   */
  private beginMatch(match: Match, time: number): void {
    const players = match.players.flatMap((who) => {
      const m = this.movers.get(who);
      return m ? [m] : [];
    });
    if (players.length > 1) {
      const lead = players[players.length - 1]?.routine;
      const until = time + (lead ? activityDuration(lead.rng, "play") : 45);
      for (const p of players) if (p.routine) p.routine.until = until;
    }
    for (const p of players) {
      p.rig.posture = p.game?.posture === "sit" ? "sit" : "stand";
      p.rig.holding = "none";
      p.rig.activity = match.game;
    }
  }

  /**
   * The agent leaves its game, whatever the reason: it picked something else, a run
   * came, it was deactivated or removed, a chain trip called it. This is the single
   * place where a game ends for a player (spec 039 changes what happens next, not this).
   * Whoever was left without a game picks another activity at once (CA3).
   */
  private leaveGame(id: string, mover: Mover): void {
    if (mover.game) releaseSpots(this.occupancy, id);
    mover.game = null;
    const departure = this.matches.leave(id, this.clock);
    if (!departure) return;
    for (const other of departure.displaced) this.displace(other);
    if (departure.started) this.beginMatch(departure.match, this.clock);
  }

  /** The game of this player ended because the partner left: it gives up the place and picks again right now. */
  private displace(id: string): void {
    const mover = this.movers.get(id);
    if (!mover) return;
    mover.game = null;
    releaseSpots(this.occupancy, id);
    this.clearActivity(mover.rig);
    if (mover.routine) endPlay(mover.routine, this.clock);
    this.dirty = true;
  }

  /** Puts every player of a running match on the shared clock of the game, or on a held frame (reduced motion). */
  private animateGames(time: number): void {
    for (const match of this.matches.all()) {
      for (const who of match.players) {
        const rig = this.movers.get(who)?.rig;
        if (!rig) continue;
        if (match.liveAt === null) rig.playClock = null;
        else if (this.reduced) rig.playClock = STATIC_CLOCK[match.game];
        else
          rig.playClock = playClock(
            match.game,
            this.matches.roleOf(who),
            time - match.liveAt,
          );
      }
    }
  }

  // ---- the phone on the way to the desk (spec 039) -----------------------------

  /**
   * Takes the phone out of whoever a run falls on while away from the desk, and puts
   * it away on sitting down. A person asleep at the desk only wakes up (no phone).
   * The places of the kitchen and the games are given up by `endRoutine` as soon as
   * the run arrives (spec 037), whatever happens here.
   */
  private runPhones(graph: RouteGraph, time: number): void {
    for (const [id, mover] of this.movers) {
      const slot = this.deskSeat(id);
      const seat = slot === undefined ? undefined : graph.seats[slot];
      const w = mover.walker;
      const atSeat =
        seat !== undefined && w.route.length === 0 && w.at === seat;
      let state = this.phones.get(id);
      if (!state) this.phones.set(id, (state = newPhone()));
      const activity = this.intents.get(id)?.activity ?? "sleep";
      const event = stepPhone(state, {
        now: time,
        activity,
        reduced: this.reduced,
        atSeat,
      });
      if (event === "none") continue;
      this.dirty = true;
      if (event === "take" && !mover.errand) {
        // The way home with the phone is an ordinary walk, never the brisk one of a trip.
        mover.hurry = false;
        mover.speed = WALK_SPEED;
      } else if (event === "stow" && activity === "rotate" && !mover.routine) {
        // The run is over on the way: the routine picks something now, from where it stands.
        const routine = startRoutine(id, time);
        routine.until = time;
        mover.routine = routine;
      }
    }
  }

  /** What the rig shows: the phone in hand while on the way, but not during a chain trip (spec 034). */
  private showPhones(): void {
    for (const [id, mover] of this.movers) {
      mover.rig.phone =
        !this.reduced &&
        !mover.errand &&
        this.phones.get(id)?.carrying === true;
    }
  }

  /** Walks the chain trips (spec 034): starts the waiting ones, steps the running ones. */
  private runErrands(graph: RouteGraph, time: number): void {
    for (const [id, until] of this.emphasis) {
      const mover = this.movers.get(id);
      if (mover) mover.rig.emphasis = until > time ? 1 : 0;
      if (until <= time) this.emphasis.delete(id);
    }
    if (this.reduced) return;
    this.trips.expire(time);
    const taken = new Set<number>();
    let active = 0;
    for (const mover of this.movers.values()) {
      const errand = mover.errand;
      if (!errand) continue;
      const arrived =
        mover.walker.route.length === 0 && mover.walker.at === errand.plan.stop;
      const gone = !this.movers.has(errand.trip.targetId);
      const phase = stepErrand(errand, arrived, gone, time);
      if (phase === "done") {
        mover.errand = null;
        mover.rig.gesture = "none";
        mover.hurry = true;
        this.dirty = true;
        continue;
      }
      mover.rig.gesture = phase === "gesture" ? errand.plan.gesture : "none";
      taken.add(errand.plan.stop);
      active += 1;
    }
    for (const trip of this.trips.heads()) {
      const origin = this.movers.get(trip.originId);
      const slot = this.deskSeat(trip.targetId);
      const seat = slot === undefined ? undefined : graph.seats[slot];
      if (!origin || !this.movers.has(trip.targetId) || seat === undefined) {
        this.trips.remove(trip);
        continue;
      }
      const w = origin.walker;
      // Busy with another walk: this one goes in right after it, from where it ends (CA5).
      if (origin.errand || w.route.length > 0 || w.at === null) continue;
      if (active >= MAX_ACTIVE_TRIPS) break;
      const patient = time - trip.at >= SPOT_WAIT_SECONDS;
      // Someone standing at the origin's own chair side blocks its way out.
      const boxedIn = (graph.adj[w.at] ?? []).some((e) => taken.has(e.to));
      if (boxedIn && !patient) continue;
      const plan = planTrip(
        graph,
        w.at,
        seat,
        trip.reaches,
        patient ? new Set() : taken,
      );
      if (!plan) continue;
      this.trips.remove(trip);
      origin.errand = startErrand(trip, plan);
      origin.speed = tripSpeed(routeLength(graph, w.at, plan.stop));
      taken.add(plan.stop);
      active += 1;
      this.dirty = true;
    }
  }

  /** While handing over (or being refused) a person faces the target's person. */
  private errandHeading(mover: Mover): number | null {
    const errand = mover.errand;
    if (!errand || errand.phase !== "gesture") return null;
    const target = this.movers.get(errand.trip.targetId)?.walker;
    if (!target) return null;
    const dx = target.x - mover.walker.x;
    const dz = target.z - mover.walker.z;
    return Math.hypot(dx, dz) > 0.05 ? Math.atan2(dx, dz) : null;
  }

  /** The way a robot faces when it stands still: towards its desk, or the station's furniture. */
  private restHeading(mover: Mover, layout: OfficeLayout): number {
    if (mover.station === "desk") {
      if (mover.game && mover.routine?.phase === "doing")
        return mover.game.facing;
      const place = mover.routine?.phase === "doing" ? mover.place : null;
      return place ? place.spot.facing : 0;
    }
    if (mover.spot !== null) return layout.service[mover.station].facing;
    return mover.rig.heading;
  }
}
