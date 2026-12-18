/**
 * Who each agent is as a person (spec 030): gender, skin, hair, clothes and build,
 * derived from the agent id alone, so the same agent is always the same person in
 * every session and for every user, with nothing stored. Pure: the engine dresses
 * the models from this description.
 */

export type Gender = "female" | "male";

/** Hair models that ship with the pack (`public/office/people/hair`). */
export type HairId =
  | "Hair_Long"
  | "Hair_Buns"
  | "Hair_SimpleParted"
  | "Hair_BuzzedFemale"
  | "Hair_Buzzed";

export type TopKind = "short" | "long";
export type JacketKind = "open" | "closed";
export type BottomKind = "long" | "shorts";

export type PersonStyle = {
  /** Identity of the look: equal keys mean equal people. */
  key: string;
  gender: Gender;
  /** Which of the two skin maps the body uses, and the multiplier that shades it. */
  skin: { map: "light" | "dark"; tint: number };
  hair: HairId;
  hairColor: number;
  beard: boolean;
  glasses: boolean;
  top: { kind: TopKind; color: number };
  jacket: { kind: JacketKind; color: number } | null;
  bottom: { kind: BottomKind; color: number };
  shoes: number;
  /** Height multiplier around the average adult. */
  height: number;
};

/** 32-bit FNV-1a: stable, fast and good enough to spread ids. */
export function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Deterministic stream of numbers in [0, 1) from a seed (mulberry32). */
function stream(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rnd: () => number, list: readonly T[]): T {
  return list[Math.floor(rnd() * list.length)] as T;
}

/** A light or dark map and the multiplier that turns it into six distinct skin tones. */
export const SKIN_TONES: readonly { map: "light" | "dark"; tint: number }[] = [
  { map: "light", tint: 0xffe6d8 },
  { map: "light", tint: 0xf4d2bd },
  { map: "light", tint: 0xd9a98a },
  { map: "dark", tint: 0xe0b394 },
  { map: "dark", tint: 0xa8785a },
  { map: "dark", tint: 0x72492f },
];

export const HAIR_COLORS: readonly number[] = [
  0x17120e, 0x2b1d14, 0x4a2f1d, 0x6b4428, 0x8a5a30, 0xb48a4a, 0xd6b878,
  0x8d3b22, 0x9a9a9a, 0xd8d6cf,
];

export const TOP_COLORS: readonly number[] = [
  0xf2f2ee, 0x2f4a7a, 0x4f8fc0, 0xb9473f, 0x3f7a58, 0xd8a53a, 0x7b4f9d,
  0x2d2f36, 0xe58aa0, 0x7a8a99, 0xd9653b, 0x5b6b3a,
];

export const BOTTOM_COLORS: readonly number[] = [
  0x252a36, 0x3a4a63, 0x6b5a45, 0x8d8f94, 0x1f3b3a, 0x4a3b32, 0xb8aa8c,
];

export const SHOE_COLORS: readonly number[] = [
  0x1c1a19, 0x3b2a20, 0xf0f0ee, 0x6a2d2a, 0x2c3d63,
];

/** Repeats make a style more likely: long and bun hair are the common ones. */
const FEMALE_HAIR: readonly HairId[] = [
  "Hair_Long",
  "Hair_Buns",
  "Hair_SimpleParted",
  "Hair_Long",
  "Hair_Buns",
  "Hair_BuzzedFemale",
];
const MALE_HAIR: readonly HairId[] = [
  "Hair_Buzzed",
  "Hair_SimpleParted",
  "Hair_Buzzed",
  "Hair_SimpleParted",
  "Hair_Long",
];

/**
 * The person an agent is. `gender` can be forced (see `peopleOf`); every other
 * draw happens in a fixed order, so forcing one trait never reshuffles the rest.
 */
export function personStyleOf(id: string, forceGender?: Gender): PersonStyle {
  const rnd = stream(hashId(id));
  const drawnGender: Gender = rnd() < 0.5 ? "female" : "male";
  const gender = forceGender ?? drawnGender;
  const skin = pick(rnd, SKIN_TONES);
  const hairPool = gender === "female" ? FEMALE_HAIR : MALE_HAIR;
  const hair = pick(rnd, hairPool);
  const hairColor = pick(rnd, HAIR_COLORS);
  const beardRoll = rnd();
  const glassesRoll = rnd();
  const topKind: TopKind = rnd() < 0.55 ? "short" : "long";
  const topColor = pick(rnd, TOP_COLORS);
  const jacketRoll = rnd();
  const jacketColor = pick(rnd, TOP_COLORS);
  const bottomKind: BottomKind = rnd() < 0.18 ? "shorts" : "long";
  const bottomColor = pick(rnd, BOTTOM_COLORS);
  const shoes = pick(rnd, SHOE_COLORS);
  const height = 0.94 + rnd() * 0.12;

  const beard = gender === "male" && beardRoll < 0.4;
  const glasses = glassesRoll < 0.3;
  const jacket =
    jacketRoll < 0.28
      ? { kind: "open" as const, color: jacketColor }
      : jacketRoll < 0.4
        ? { kind: "closed" as const, color: jacketColor }
        : null;

  const style: PersonStyle = {
    key: "",
    gender,
    skin,
    hair,
    hairColor,
    beard,
    glasses,
    top: { kind: topKind, color: topColor },
    jacket,
    bottom: { kind: bottomKind, color: bottomColor },
    shoes,
    height,
  };
  style.key = [
    gender,
    skin.map,
    skin.tint.toString(16),
    hair,
    hairColor.toString(16),
    beard ? "b" : "-",
    glasses ? "g" : "-",
    topKind,
    topColor.toString(16),
    jacket ? `${jacket.kind}${jacket.color.toString(16)}` : "-",
    bottomKind,
    bottomColor.toString(16),
    shoes.toString(16),
    height.toFixed(2),
  ].join("|");
  return style;
}

/** From this many people on, the office must show both a man and a woman (CA1). */
export const MIXED_FROM = 4;

/**
 * One person per id, in order. The gender comes from the id, except in the rare
 * case where a team of `MIXED_FROM` or more would be all one gender: then the
 * person with the lowest id hash takes the other one, so the office always has
 * both.
 */
export function peopleOf(ids: readonly string[]): Map<string, PersonStyle> {
  const out = new Map<string, PersonStyle>();
  for (const id of ids) out.set(id, personStyleOf(id));
  if (ids.length < MIXED_FROM) return out;
  const genders = new Set([...out.values()].map((p) => p.gender));
  if (genders.size > 1) return out;
  const only = [...genders][0];
  const flip: Gender = only === "female" ? "male" : "female";
  const chosen = [...ids].sort(
    (a, b) => hashId(a) - hashId(b) || (a < b ? -1 : 1),
  )[0];
  if (chosen !== undefined) out.set(chosen, personStyleOf(chosen, flip));
  return out;
}
