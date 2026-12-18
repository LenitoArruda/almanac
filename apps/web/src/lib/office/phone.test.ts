import { describe, expect, it } from "vitest";
import {
  PHONE_HOLD_S,
  SIT_DWELL_S,
  holdsDesk,
  newPhone,
  stepPhone,
  type PhoneInput,
  type PhoneState,
} from "./phone";

const input = (over: Partial<PhoneInput> = {}): PhoneInput => ({
  now: 0,
  activity: "work",
  reduced: false,
  atSeat: false,
  ...over,
});

/** A person that was idle away from the desk when a run fell on it. */
function away(): PhoneState {
  const state = newPhone();
  stepPhone(state, input({ activity: "rotate" }));
  return state;
}

describe("the phone on the way to the desk (spec 039)", () => {
  it("takes the phone out when a run falls on someone away from the desk (CA1)", () => {
    const state = away();
    expect(stepPhone(state, input({ now: 1 }))).toBe("take");
    expect(state.carrying).toBe(true);
  });

  it("keeps the phone in hand all the way and puts it away on getting to the desk (CA2)", () => {
    const state = away();
    stepPhone(state, input({ now: 1 }));
    for (let t = 2; t < 12; t += 1)
      expect(stepPhone(state, input({ now: t }))).toBe("none");
    expect(state.carrying).toBe(true);
    expect(stepPhone(state, input({ now: 12, atSeat: true }))).toBe("settle");
    expect(state.carrying).toBe(false);
    expect(stepPhone(state, input({ now: 13, atSeat: true }))).toBe("none");
  });

  it("never takes it out of someone asleep, or already, at the desk (CA3)", () => {
    const state = away();
    expect(stepPhone(state, input({ now: 1, atSeat: true }))).toBe("none");
    expect(state.carrying).toBe(false);
    // A run that goes on does not take it either, wherever the person walks for the stations later.
    expect(stepPhone(state, input({ now: 2, atSeat: false }))).toBe("none");
    expect(state.carrying).toBe(false);
  });

  it("does not take it out when the person was already working (a trip of spec 028)", () => {
    const state = newPhone();
    stepPhone(state, input({ now: 0, atSeat: true }));
    expect(stepPhone(state, input({ now: 5, atSeat: false }))).toBe("none");
  });

  it("keeps it in hand through a quick sequence of runs (CA5)", () => {
    const state = away();
    stepPhone(state, input({ now: 1 }));
    // The first run ends and the next one starts within the grace.
    expect(stepPhone(state, input({ now: 3, activity: "rotate" }))).toBe(
      "none",
    );
    expect(
      stepPhone(
        state,
        input({ now: 3 + PHONE_HOLD_S - 0.1, activity: "rotate" }),
      ),
    ).toBe("none");
    expect(stepPhone(state, input({ now: 5.5 }))).toBe("none");
    expect(state.carrying).toBe(true);
    // The grace starts over with each end.
    expect(stepPhone(state, input({ now: 7, activity: "rotate" }))).toBe(
      "none",
    );
    expect(stepPhone(state, input({ now: 8, activity: "rotate" }))).toBe(
      "none",
    );
    expect(state.carrying).toBe(true);
  });

  it("puts it away when the run ends and the person is still on the way (CA6)", () => {
    const state = away();
    stepPhone(state, input({ now: 1 }));
    stepPhone(state, input({ now: 4, activity: "rotate" }));
    expect(
      stepPhone(state, input({ now: 4 + PHONE_HOLD_S, activity: "rotate" })),
    ).toBe("stow");
    expect(state.carrying).toBe(false);
    expect(stepPhone(state, input({ now: 9, activity: "rotate" }))).toBe(
      "none",
    );
  });

  it("puts it away and sits when it gets to the desk after the run ended", () => {
    const state = away();
    stepPhone(state, input({ now: 1 }));
    stepPhone(state, input({ now: 4, activity: "rotate" }));
    expect(
      stepPhone(state, input({ now: 5, activity: "rotate", atSeat: true })),
    ).toBe("settle");
    expect(state.carrying).toBe(false);
  });

  it("puts it away at once when the agent is deactivated on the way", () => {
    const state = away();
    stepPhone(state, input({ now: 1 }));
    expect(stepPhone(state, input({ now: 2, activity: "sleep" }))).toBe("stow");
    expect(state.carrying).toBe(false);
  });

  it("takes it out again for the next run once it is away again", () => {
    const state = away();
    stepPhone(state, input({ now: 1 }));
    stepPhone(state, input({ now: 2, atSeat: true }));
    stepPhone(state, input({ now: 3, activity: "rotate", atSeat: true }));
    expect(stepPhone(state, input({ now: 4 }))).toBe("take");
  });

  it("has no phone without motion (reduced motion, CA8)", () => {
    const state = away();
    expect(stepPhone(state, input({ now: 1, reduced: true }))).toBe("none");
    expect(state.carrying).toBe(false);
    const carrying = away();
    stepPhone(carrying, input({ now: 1 }));
    stepPhone(carrying, input({ now: 2, reduced: true }));
    expect(carrying.carrying).toBe(false);
  });

  it("holds the person at the desk with the phone out, and for a moment after sitting down", () => {
    const state = away();
    expect(holdsDesk(state, 0)).toBe(false);
    stepPhone(state, input({ now: 1 }));
    expect(holdsDesk(state, 1)).toBe(true);
    stepPhone(state, input({ now: 9, atSeat: true }));
    expect(holdsDesk(state, 9)).toBe(true);
    expect(holdsDesk(state, 9 + SIT_DWELL_S - 0.1)).toBe(true);
    expect(holdsDesk(state, 9 + SIT_DWELL_S)).toBe(false);
  });
});
