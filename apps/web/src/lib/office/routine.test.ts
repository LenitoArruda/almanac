import { describe, expect, it } from "vitest";
import {
  DEFER_S,
  EAT_SPOTS,
  MAX_ROUTINE_WALKERS,
  RETRY_S,
  ROUTINE_ACTIVITIES,
  START_DELAY_MAX_S,
  activityDuration,
  endPlay,
  hashSeed,
  inviteToPlay,
  mulberry32,
  pickActivity,
  pickEatSpot,
  startRoutine,
  stepRoutine,
  type Routine,
  type RoutineActivity,
  type RoutineInput,
} from "./routine";

const BOTH: RoutineActivity[] = ["eat", "nap"];
const input = (over: Partial<RoutineInput> = {}): RoutineInput => ({
  now: 0,
  arrived: false,
  available: BOTH,
  canWalk: true,
  frozen: false,
  ...over,
});

/** Plays a routine on a 0.1 s clock where every walk takes `walk` seconds; returns the activities in order. */
function play(
  id: string,
  seconds: number,
  opts: { walk?: number; available?: RoutineActivity[] } = {},
): { activities: RoutineActivity[]; at: number[] } {
  const routine = startRoutine(id, 0);
  const activities: RoutineActivity[] = [];
  const at: number[] = [];
  let arriveAt = Infinity;
  for (let now = 0; now < seconds; now += 0.1) {
    const event = stepRoutine(
      routine,
      input({
        now,
        arrived: now >= arriveAt,
        available: opts.available ?? BOTH,
      }),
    );
    if (event === "chosen") {
      if (routine.activity) activities.push(routine.activity);
      at.push(now);
      arriveAt = now + (opts.walk ?? 5);
    }
  }
  return { activities, at };
}

describe("seeded generator", () => {
  it("replays the same sequence for the same seed and differs between seeds", () => {
    const a = mulberry32(hashSeed("agent-1"));
    const b = mulberry32(hashSeed("agent-1"));
    const c = mulberry32(hashSeed("agent-2"));
    const first = Array.from({ length: 5 }, () => a());
    expect(Array.from({ length: 5 }, () => b())).toEqual(first);
    expect(Array.from({ length: 5 }, () => c())).not.toEqual(first);
    for (const n of first) {
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
    }
  });
});

describe("pickActivity", () => {
  it("never repeats the last activity (CA2)", () => {
    const rng = mulberry32(7);
    for (let i = 0; i < 200; i += 1) {
      expect(pickActivity(rng, "eat", BOTH)).toBe("nap");
      expect(pickActivity(rng, "nap", BOTH)).toBe("eat");
    }
  });

  it("draws by weight among what is available", () => {
    const rng = mulberry32(3);
    const seen = new Set<RoutineActivity | null>();
    for (let i = 0; i < 100; i += 1) seen.add(pickActivity(rng, null, BOTH));
    expect(seen).toEqual(new Set(["eat", "nap"]));
  });

  it("leaves out what is not available, and is null with nothing else to do (CA3)", () => {
    const rng = mulberry32(1);
    expect(pickActivity(rng, null, ["nap"])).toBe("nap");
    expect(pickActivity(rng, "nap", ["nap"])).toBeNull();
    expect(pickActivity(rng, null, [])).toBeNull();
  });

  it("lasts between 20 and 60 seconds", () => {
    const rng = mulberry32(11);
    for (let i = 0; i < 200; i += 1) {
      for (const kind of BOTH) {
        const s = activityDuration(rng, kind);
        expect(s).toBeGreaterThanOrEqual(ROUTINE_ACTIVITIES[kind].minS);
        expect(s).toBeLessThanOrEqual(ROUTINE_ACTIVITIES[kind].maxS);
      }
    }
    expect(ROUTINE_ACTIVITIES.eat.minS).toBe(20);
    expect(ROUTINE_ACTIVITIES.eat.maxS).toBe(60);
  });
});

describe("stepRoutine", () => {
  it("waits a seeded moment, chooses, walks, arrives and then stays for its duration (CA1)", () => {
    const routine = startRoutine("a", 0);
    expect(routine.phase).toBe("choose");
    expect(routine.until).toBeLessThanOrEqual(START_DELAY_MAX_S);
    expect(stepRoutine(routine, input({ now: 0 }))).toBe("none");

    expect(stepRoutine(routine, input({ now: START_DELAY_MAX_S }))).toBe(
      "chosen",
    );
    expect(routine.phase).toBe("going");
    const first = routine.activity;
    expect(first).not.toBeNull();

    expect(stepRoutine(routine, input({ now: 12, arrived: false }))).toBe(
      "none",
    );
    expect(stepRoutine(routine, input({ now: 15, arrived: true }))).toBe(
      "arrived",
    );
    expect(routine.phase).toBe("doing");
    // The time is counted from the arrival, not from the departure.
    const stay = routine.until - 15;
    expect(stay).toBeGreaterThanOrEqual(20);
    expect(stay).toBeLessThanOrEqual(60);

    expect(stepRoutine(routine, input({ now: 15 + stay - 0.1 }))).toBe("none");
    expect(stepRoutine(routine, input({ now: 15 + stay }))).toBe("chosen");
    expect(routine.activity).not.toBe(first);
  });

  it("alternates between eating and napping and never stays idle for long (CA1, CA2)", () => {
    const { activities, at } = play("agent-x", 600);
    expect(activities.length).toBeGreaterThan(5);
    for (let i = 1; i < activities.length; i += 1) {
      expect(activities[i]).not.toBe(activities[i - 1]);
    }
    // 20 to 60 s of activity plus a 5 s walk: no gap between two choices is longer than that.
    for (let i = 1; i < at.length; i += 1) {
      expect((at[i] ?? 0) - (at[i - 1] ?? 0)).toBeLessThan(66);
    }
  });

  it("is reproducible from the seed and not in step between agents (CA2)", () => {
    const again = play("agent-x", 600);
    expect(play("agent-x", 600)).toEqual(again);
    const others = ["a", "b", "c", "d", "e", "f"].map((id) => play(id, 600));
    const firstChoices = new Set(others.map((o) => o.at[0]?.toFixed(1)));
    expect(firstChoices.size).toBeGreaterThan(3);
    const switches = new Set(others.map((o) => o.at.slice(0, 4).join(",")));
    expect(switches.size).toBe(others.length);
  });

  it("falls back to napping when the kitchen is full, and stays on when it cannot change (CA3)", () => {
    const routine = startRoutine("busy", 0);
    expect(stepRoutine(routine, input({ now: 20, available: ["nap"] }))).toBe(
      "chosen",
    );
    expect(routine.activity).toBe("nap");
    stepRoutine(routine, input({ now: 21, arrived: true, available: ["nap"] }));
    const end = routine.until;
    // Napped, the kitchen is still full: nothing else to do, so it asks again later.
    expect(stepRoutine(routine, input({ now: end, available: ["nap"] }))).toBe(
      "none",
    );
    expect(routine.phase).toBe("doing");
    expect(routine.until).toBeCloseTo(end + RETRY_S);
    // A place frees up: it goes to eat.
    expect(
      stepRoutine(routine, input({ now: end + RETRY_S, available: BOTH })),
    ).toBe("chosen");
    expect(routine.activity).toBe("eat");
  });

  it("defers a switch while too many people are walking", () => {
    const routine: Routine = startRoutine("slow", 0);
    expect(stepRoutine(routine, input({ now: 20, canWalk: false }))).toBe(
      "none",
    );
    expect(routine.phase).toBe("choose");
    expect(routine.until).toBeCloseTo(20 + DEFER_S);
    expect(
      stepRoutine(routine, input({ now: 20 + DEFER_S, canWalk: true })),
    ).toBe("chosen");
    expect(MAX_ROUTINE_WALKERS).toBeGreaterThan(0);
  });

  it("frozen (reduced motion): chooses at once and never times out (CA7)", () => {
    const routine = startRoutine("calm", 0);
    expect(stepRoutine(routine, input({ now: 0, frozen: true }))).toBe(
      "chosen",
    );
    expect(
      stepRoutine(routine, input({ now: 1, arrived: true, frozen: true })),
    ).toBe("arrived");
    expect(stepRoutine(routine, input({ now: 9999, frozen: true }))).toBe(
      "none",
    );
    expect(routine.phase).toBe("doing");
  });
});

describe("pickEatSpot", () => {
  it("prefers the table by weight, but only among the points with a free place", () => {
    const rng = mulberry32(5);
    const counts = new Map<string, number>();
    for (let i = 0; i < 300; i += 1) {
      const spot = pickEatSpot(rng, () => 1);
      counts.set(
        spot?.pointId ?? "none",
        (counts.get(spot?.pointId ?? "none") ?? 0) + 1,
      );
    }
    expect(counts.get("kitchen-dining")).toBeGreaterThan(
      counts.get("kitchen-counter") ?? 0,
    );
    expect(counts.get("kitchen-counter")).toBeGreaterThan(0);
    expect(
      pickEatSpot(rng, (id) => (id === "kitchen-counter" ? 1 : 0))?.pointId,
    ).toBe("kitchen-counter");
    expect(pickEatSpot(rng, () => 0)).toBeNull();
    expect(EAT_SPOTS.map((s) => s.holds)).toEqual(["food", "cup"]);
  });
});

describe("play in the routine (spec 038)", () => {
  it("is on the menu with a 30 to 90 second match", () => {
    expect(ROUTINE_ACTIVITIES.play).toMatchObject({ minS: 30, maxS: 90 });
    const rng = mulberry32(4);
    for (let i = 0; i < 200; i += 1) {
      const d = activityDuration(rng, "play");
      expect(d).toBeGreaterThanOrEqual(30);
      expect(d).toBeLessThanOrEqual(90);
    }
  });

  it("is picked, but never twice in a row", () => {
    const rng = mulberry32(8);
    const all: RoutineActivity[] = ["eat", "nap", "play"];
    const seen = new Set<RoutineActivity | null>();
    for (let i = 0; i < 200; i += 1) {
      seen.add(pickActivity(rng, "play", all));
      expect(pickActivity(rng, "play", all)).not.toBe("play");
    }
    expect(seen.has("eat") && seen.has("nap")).toBe(true);
    expect(pickActivity(mulberry32(1), "nap", all)).not.toBe("nap");
  });

  it("calls an invited agent to the game whatever it was doing, and ends it when the partner leaves", () => {
    const routine = startRoutine("guest", 0);
    routine.phase = "doing";
    routine.activity = "nap";
    routine.until = 99;
    inviteToPlay(routine);
    expect(routine).toMatchObject({ phase: "going", activity: "play" });
    // It arrives and plays; the partner leaves: it picks the next activity at once, and not play again.
    stepRoutine(
      routine,
      input({ now: 10, arrived: true, available: ["eat", "nap", "play"] }),
    );
    expect(routine.phase).toBe("doing");
    endPlay(routine, 20);
    expect(
      stepRoutine(
        routine,
        input({ now: 20, available: ["eat", "nap", "play"] }),
      ),
    ).toBe("chosen");
    expect(routine.activity).not.toBe("play");
  });
});
