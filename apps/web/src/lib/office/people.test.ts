import { describe, expect, it } from "vitest";
import {
  hashId,
  MIXED_FROM,
  peopleOf,
  personStyleOf,
  SKIN_TONES,
} from "./people";

const ids = (n: number, prefix = "agent") =>
  Array.from({ length: n }, (_, i) => `${prefix}-${i}-${hashId(`${i}`)}`);

describe("personStyleOf", () => {
  it("is the same person for the same id, every time (CA2)", () => {
    for (const id of ids(40)) {
      expect(personStyleOf(id)).toEqual(personStyleOf(id));
    }
  });

  it("does not depend on the rest of the team when it is mixed", () => {
    const team = ids(10, "mixed");
    const people = peopleOf(team);
    expect(new Set([...people.values()].map((p) => p.gender)).size).toBe(2);
    for (const id of team) expect(people.get(id)).toEqual(personStyleOf(id));
  });

  it("makes both men and women, about half each", () => {
    const people = ids(200).map((id) => personStyleOf(id));
    const women = people.filter((p) => p.gender === "female").length;
    expect(women).toBeGreaterThan(70);
    expect(women).toBeLessThan(130);
  });

  it("only gives a beard to men and the hair that fits the pack", () => {
    for (const id of ids(200)) {
      const p = personStyleOf(id);
      if (p.beard) expect(p.gender).toBe("male");
      expect(p.hair).toMatch(/^Hair_/);
      expect(SKIN_TONES.some((t) => t.tint === p.skin.tint)).toBe(true);
      expect(p.height).toBeGreaterThanOrEqual(0.94);
      expect(p.height).toBeLessThanOrEqual(1.06);
    }
  });

  it("makes two agents look different in almost every pair (CA2)", () => {
    const people = ids(30).map((id) => personStyleOf(id));
    expect(new Set(people.map((p) => p.key)).size).toBe(30);
    let alike = 0;
    let pairs = 0;
    for (let i = 0; i < people.length; i++) {
      for (let j = i + 1; j < people.length; j++) {
        const a = people[i]!;
        const b = people[j]!;
        pairs++;
        // "Alike at a glance": same gender, skin, hair and top colour.
        if (
          a.gender === b.gender &&
          a.skin.tint === b.skin.tint &&
          a.hair === b.hair &&
          a.top.color === b.top.color
        )
          alike++;
      }
    }
    expect(alike / pairs).toBeLessThan(0.02);
  });

  it("changes only the gender-dependent traits when the gender is forced", () => {
    const id = "agent-force";
    const drawn = personStyleOf(id);
    const other = drawn.gender === "female" ? "male" : "female";
    const forced = personStyleOf(id, other);
    expect(forced.gender).toBe(other);
    expect(forced.skin).toEqual(drawn.skin);
    expect(forced.top).toEqual(drawn.top);
    expect(forced.bottom).toEqual(drawn.bottom);
    expect(forced.height).toBe(drawn.height);
  });
});

describe("peopleOf", () => {
  it("has men and women in any team of four or more (CA1)", () => {
    for (let n = MIXED_FROM; n <= 12; n++) {
      for (let seed = 0; seed < 60; seed++) {
        const team = peopleOf(ids(n, `team${seed}`));
        const genders = new Set([...team.values()].map((p) => p.gender));
        expect(genders.size).toBe(2);
      }
    }
  });

  it("leaves small teams as the ids draw them", () => {
    const team = peopleOf(["solo"]);
    expect(team.get("solo")).toEqual(personStyleOf("solo"));
  });

  it("is stable: the same team gives the same people", () => {
    const team = ids(8, "stable");
    expect(peopleOf(team)).toEqual(peopleOf([...team]));
  });
});
