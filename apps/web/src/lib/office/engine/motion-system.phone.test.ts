import { describe, expect, it } from "vitest";
import { Group } from "three";
import { assignDesks, buildLayout } from "../layout";
import type { ActivityIntent, MotionIntent } from "../motion";
import { PHONE_HOLD_S, SIT_DWELL_S } from "../phone";
import { WALK_SPEED, type RouteGraph } from "../routing";
import { MotionSystem } from "./motion-system";
import type { PersonRig } from "./person-rig";

const DT = 0.1;

type Fake = {
  root: Group;
  heading: number;
  moving: boolean;
  gesture: string;
  emphasis: number;
  reduced: boolean;
  steered: boolean;
  posture: string;
  activity: string;
  holding: string;
  phone: boolean;
  isLeaving: boolean;
};

function fakeRig(): Fake {
  return {
    root: new Group(),
    heading: 0,
    moving: false,
    gesture: "none",
    emphasis: 0,
    reduced: false,
    steered: false,
    posture: "auto",
    activity: "none",
    holding: "none",
    phone: false,
    isLeaving: false,
  };
}

/** An office of a few people, each with a desk, driven by hand. */
function office(ids: string[] = ["a", "b", "c"]) {
  const layout = buildLayout(ids.length);
  const slots = assignDesks(new Map(), ids);
  const rigs = new Map<string, Fake>(ids.map((id) => [id, fakeRig()]));
  const ms = new MotionSystem(
    rigs as unknown as ReadonlyMap<string, PersonRig>,
    document.createElement("div"),
    (id) => slots.get(id),
  );
  ms.setLayout(layout);
  const activity = new Map<string, ActivityIntent>(
    ids.map((id) => [id, "rotate"]),
  );
  const station = new Map<string, MotionIntent["station"]>();
  let time = 0;
  const push = () =>
    ms.setIntents(
      new Map(
        ids.map((id) => [
          id,
          {
            station: station.get(id) ?? "desk",
            midRun: false,
            bubble: null,
            activity: activity.get(id) ?? "rotate",
          },
        ]),
      ),
    );
  push();
  const step = (seconds: number, each?: () => void) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      time += DT;
      ms.step(DT, time);
      each?.();
    }
  };
  const at = (id: string) => {
    const p = rigs.get(id)!.root.position;
    return { x: p.x, z: p.z };
  };
  return {
    ms,
    rigs,
    step,
    at,
    set: (id: string, next: ActivityIntent) => {
      activity.set(id, next);
      push();
    },
    wantStation: (id: string, next: MotionIntent["station"]) => {
      station.set(id, next);
      push();
    },
    now: () => time,
    occupied: () =>
      [...(ms as unknown as { occupancy: Map<string, string> }).occupancy]
        .length,
    holder: (id: string) =>
      [...(ms as unknown as { occupancy: Map<string, string> }).occupancy]
        .filter(([, who]) => who === id)
        .map(([spot]) => spot),
    /** The routine of the first agent runs until it is doing `what`. */
    until: (id: string, what: string[], max = 400) => {
      const rig = rigs.get(id)!;
      for (let t = 0; t < max; t += DT) {
        if (what.includes(rig.activity)) return true;
        time += DT;
        ms.step(DT, time);
      }
      return what.includes(rig.activity);
    },
    /** Where the person sits at its desk. */
    seatOf: (id: string) => {
      const graph = (ms as unknown as { graph: RouteGraph }).graph;
      const p = graph.points[graph.seats[slots.get(id)!]!]!;
      return { x: p.x, z: p.z };
    },
  };
}

describe("the phone on the way back to the desk (spec 039)", () => {
  it("takes the phone and walks to its own desk at a normal pace, without jumping (CA1, CA9)", () => {
    const o = office();
    expect(o.until("a", ["eat", "sip"])).toBe(true);
    o.step(2);
    o.set("a", "work");
    o.step(DT);
    const rig = o.rigs.get("a")!;
    expect(rig.phone).toBe(true);
    expect(rig.activity).toBe("none");
    expect(rig.holding).toBe("none");
    let last = o.at("a");
    let walked = 0;
    let frames = 0;
    o.step(60, () => {
      const now = o.at("a");
      const d = Math.hypot(now.x - last.x, now.z - last.z);
      expect(d).toBeLessThanOrEqual(WALK_SPEED * DT * 1.01);
      walked += d;
      last = now;
      frames += 1;
    });
    expect(frames).toBeGreaterThan(0);
    expect(walked).toBeGreaterThan(5);
  });

  it("puts the phone away when it sits at its desk (CA2)", () => {
    const o = office();
    o.until("a", ["eat", "sip"]);
    o.set("a", "work");
    o.step(DT);
    const rig = o.rigs.get("a")!;
    expect(rig.phone).toBe(true);
    let stowedAt = -1;
    o.step(60, () => {
      if (stowedAt < 0 && !rig.phone) stowedAt = o.now();
    });
    expect(stowedAt).toBeGreaterThan(0);
    const seat = o.seatOf("a");
    expect(o.at("a").x).toBeCloseTo(seat.x, 0);
    expect(rig.moving).toBe(false);
    expect(rig.phone).toBe(false);
  });

  it("only wakes up someone asleep at the desk, in place and without the phone (CA3)", () => {
    const o = office();
    expect(o.until("a", ["nap"])).toBe(true);
    o.step(2);
    const before = o.at("a");
    const rig = o.rigs.get("a")!;
    o.set("a", "work");
    o.step(5, () => {
      expect(rig.phone).toBe(false);
      expect(o.at("a")).toEqual(before);
    });
    expect(rig.activity).toBe("none");
    expect(rig.posture).toBe("auto");
  });

  it("gives the place of the kitchen back the moment the phone comes out (CA4)", () => {
    const o = office();
    o.until("a", ["eat", "sip"]);
    expect(o.holder("a").length).toBe(1);
    o.set("a", "work");
    o.step(DT);
    expect(o.holder("a")).toEqual([]);
    expect(o.rigs.get("a")!.phone).toBe(true);
  });

  it("keeps the phone in hand through a quick sequence of runs (CA5)", () => {
    const o = office();
    o.until("a", ["eat", "sip"]);
    o.set("a", "work");
    o.step(DT);
    const rig = o.rigs.get("a")!;
    let drops = 0;
    let was = rig.phone;
    const watch = () => {
      if (was && !rig.phone) drops += 1;
      was = rig.phone;
    };
    o.step(1, watch);
    o.set("a", "rotate");
    o.step(1, watch);
    o.set("a", "work");
    o.step(1, watch);
    o.set("a", "rotate");
    o.step(1.5, watch);
    o.set("a", "work");
    o.step(1, watch);
    expect(drops).toBe(0);
    expect(rig.phone).toBe(true);
  });

  it("puts the phone away when the run ends on the way and goes on with the routine from where it is (CA6)", () => {
    const o = office();
    o.until("a", ["eat", "sip"]);
    o.set("a", "work");
    o.step(1.5);
    const rig = o.rigs.get("a")!;
    expect(rig.phone).toBe(true);
    const there = o.at("a");
    o.set("a", "rotate");
    o.step(PHONE_HOLD_S - 0.3);
    expect(rig.phone).toBe(true);
    o.step(0.6);
    expect(rig.phone).toBe(false);
    // It did not go back to the kitchen chair it left: it is on its way, still far from where it started.
    const now = o.at("a");
    expect(Math.hypot(now.x - there.x, now.z - there.z)).toBeLessThan(
      WALK_SPEED * (PHONE_HOLD_S + 0.5) + 0.5,
    );
    const routine = (
      o.ms as unknown as { movers: Map<string, { routine: unknown }> }
    ).movers.get("a")!.routine;
    expect(routine).not.toBeNull();
  });

  it("goes to the desk first when the run wants the tools, and only then walks there (spec 028)", () => {
    const o = office();
    o.until("a", ["eat", "sip"]);
    o.wantStation("a", "tools");
    o.set("a", "work");
    const rig = o.rigs.get("a")!;
    const seat = o.seatOf("a");
    let reachedSeat = -1;
    let leftSeat = -1;
    o.step(80, () => {
      const p = o.at("a");
      const near = Math.hypot(p.x - seat.x, p.z - seat.z) < 0.6;
      if (near && reachedSeat < 0) reachedSeat = o.now();
      if (reachedSeat > 0 && leftSeat < 0 && !near) leftSeat = o.now();
    });
    expect(reachedSeat).toBeGreaterThan(0);
    expect(leftSeat).toBeGreaterThan(reachedSeat + SIT_DWELL_S - 0.5);
    expect(rig.phone).toBe(false);
  });

  it("shows no phone while the person walks a chain trip (CA7)", () => {
    const o = office();
    o.until("a", ["eat", "sip"]);
    o.set("a", "work");
    o.step(DT);
    const rig = o.rigs.get("a")!;
    expect(rig.phone).toBe(true);
    // The trip waits for the person to stop; with the phone in hand it starts once it sat down.
    o.ms.walkTrip({ originId: "a", targetId: "b", reaches: true, at: o.now() });
    const mover = (
      o.ms as unknown as { movers: Map<string, { errand: unknown }> }
    ).movers.get("a")!;
    let shownDuringTrip = false;
    let tripStarted = false;
    o.step(80, () => {
      if (mover.errand) tripStarted = true;
      if (mover.errand && rig.phone) shownDuringTrip = true;
    });
    expect(tripStarted).toBe(true);
    expect(shownDuringTrip).toBe(false);
  });

  it("appears at the desk without walking and without the phone with reduced motion (CA8)", () => {
    const o = office();
    o.until("a", ["eat", "sip"]);
    o.ms.setReduced(true);
    o.set("a", "work");
    const rig = o.rigs.get("a")!;
    const seat = o.seatOf("a");
    o.step(1, () => {
      expect(rig.phone).toBe(false);
      expect(rig.moving).toBe(false);
    });
    expect(o.at("a").x).toBeCloseTo(seat.x, 0);
  });

  it("gives the phone no trace when the agent is gone", () => {
    const o = office();
    o.until("a", ["eat", "sip"]);
    o.set("a", "work");
    o.step(DT);
    o.ms.forget("a");
    expect(o.rigs.get("a")!.phone).toBe(false);
    expect(o.holder("a")).toEqual([]);
  });
});
