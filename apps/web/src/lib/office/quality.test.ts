import { describe, expect, it } from "vitest";
import {
  detectQuality,
  effectivePreset,
  lower,
  PRESETS,
  readQualityChoice,
  writeQualityChoice,
  type MachineInfo,
} from "./quality";

const machine = (over: Partial<MachineInfo>): MachineInfo => ({
  gpu: null,
  cores: 8,
  memoryGb: 8,
  mobile: false,
  pixelRatio: 1,
  ...over,
});

describe("detectQuality", () => {
  it("picks high for a dedicated GPU and many cores", () => {
    expect(
      detectQuality(
        machine({ gpu: "ANGLE (NVIDIA GeForce RTX 3060)", cores: 12 }),
      ),
    ).toBe("high");
  });

  it("picks low for software rendering and for phones", () => {
    expect(detectQuality(machine({ gpu: "Google SwiftShader" }))).toBe("low");
    expect(detectQuality(machine({ mobile: true }))).toBe("low");
  });

  it("picks medium or low for integrated GPUs, by cores", () => {
    const intel = "ANGLE (Intel(R) UHD Graphics 620)";
    expect(detectQuality(machine({ gpu: intel, cores: 8 }))).toBe("medium");
    expect(detectQuality(machine({ gpu: intel, cores: 4 }))).toBe("low");
  });

  it("falls back to the cores when the GPU is unknown", () => {
    expect(detectQuality(machine({ cores: 2 }))).toBe("low");
    expect(detectQuality(machine({ cores: 4 }))).toBe("medium");
    expect(detectQuality(machine({ cores: 16 }))).toBe("high");
  });
});

describe("quality choice", () => {
  it("defaults to auto and round-trips a manual choice", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    expect(readQualityChoice(storage)).toBe("auto");
    writeQualityChoice(storage, "low");
    expect(readQualityChoice(storage)).toBe("low");
    store.set("office-quality", "ultra");
    expect(readQualityChoice(storage)).toBe("auto");
  });

  it("survives a storage that throws", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readQualityChoice(broken)).toBe("auto");
    expect(() => writeQualityChoice(broken, "high")).not.toThrow();
  });
});

describe("effectivePreset", () => {
  it("uses the preset as is up to 30 agents", () => {
    expect(effectivePreset("high", 30)).toBe(PRESETS.high);
  });

  it("sheds detail beyond 30 and drops shadows beyond 60", () => {
    expect(effectivePreset("high", 31)).toBe(PRESETS.medium);
    expect(effectivePreset("low", 31)).toBe(PRESETS.low);
    const huge = effectivePreset("high", 61);
    expect(huge.shadows).toBe(false);
    expect(huge.detail).toBe(1);
  });

  it("lowers one step at a time", () => {
    expect(lower("high")).toBe("medium");
    expect(lower("medium")).toBe("low");
    expect(lower("low")).toBe("low");
  });
});

describe("furniture detail (spec 031)", () => {
  it("has a complete set of furniture at every level, more detail as the level rises", () => {
    expect(PRESETS.low.props).toBe(1);
    expect(PRESETS.medium.props).toBe(2);
    expect(PRESETS.high.props).toBe(3);
  });

  it("keeps the ambient animation off only at the lowest level", () => {
    expect(PRESETS.high.ambient).toBe(true);
    expect(PRESETS.medium.ambient).toBe(true);
    expect(PRESETS.low.ambient).toBe(false);
  });
});
