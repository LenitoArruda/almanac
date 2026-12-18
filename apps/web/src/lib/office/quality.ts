/**
 * Render quality levels (spec 027, CA11 and CA13), pure: the engine applies the
 * preset. The level is chosen from the machine on first visit, can be changed by
 * hand (kept in localStorage) and changes without reloading the scene.
 */

export type QualityLevel = "high" | "medium" | "low";
export type QualityChoice = QualityLevel | "auto";

export const QUALITY_LEVELS: readonly QualityLevel[] = [
  "high",
  "medium",
  "low",
];

export type QualityPreset = {
  /** Upper bound for the device pixel ratio. */
  maxPixelRatio: number;
  shadows: boolean;
  shadowMapSize: number;
  /** Ambient occlusion pass. */
  ao: boolean;
  /** Glow on active elements. */
  bloom: boolean;
  /** Hardware antialiasing (MSAA). */
  msaa: boolean;
  /** Robot geometry segments: 2 detailed, 1 coarse. */
  detail: 1 | 2;
  /** Environment reflections on the materials. */
  reflections: boolean;
  /** Furniture detail (spec 031): 1 core pieces, 2 adds decoration, 3 adds small things and lamps. */
  props: 1 | 2 | 3;
  /** Plants, curtains and screens move gently (spec 031); off at the lowest level. */
  ambient: boolean;
};

export const PRESETS: Record<QualityLevel, QualityPreset> = {
  high: {
    maxPixelRatio: 2,
    shadows: true,
    shadowMapSize: 2048,
    ao: true,
    bloom: true,
    msaa: true,
    detail: 2,
    reflections: true,
    props: 3,
    ambient: true,
  },
  medium: {
    maxPixelRatio: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    ao: false,
    bloom: true,
    msaa: true,
    detail: 2,
    reflections: true,
    props: 2,
    ambient: true,
  },
  low: {
    maxPixelRatio: 1,
    shadows: false,
    shadowMapSize: 512,
    ao: false,
    bloom: false,
    msaa: false,
    detail: 1,
    reflections: false,
    props: 1,
    ambient: false,
  },
};

export const QUALITY_LABEL: Record<QualityChoice, string> = {
  auto: "Auto",
  high: "High",
  medium: "Medium",
  low: "Low",
};

/** What the machine reports; injected so the detection is testable. */
export type MachineInfo = {
  /** `UNMASKED_RENDERER_WEBGL` when the browser exposes it. */
  gpu: string | null;
  cores: number;
  memoryGb: number | null;
  mobile: boolean;
  /** Prefers reduced data or motion hint is not used; this is the device pixel ratio. */
  pixelRatio: number;
};

const SOFTWARE_GPU =
  /swiftshader|llvmpipe|softpipe|software|microsoft basic|mesa offscreen/i;
const WEAK_GPU =
  /intel.*(hd|uhd|iris|graphics)|mali|adreno|powervr|apple gpu.*a\d|videocore|amd.*(vega 8|radeon graphics)(?!.*rx)/i;
const STRONG_GPU =
  /nvidia|geforce|rtx|gtx|radeon rx|radeon pro|apple m\d|quadro/i;

/** A starting level for this machine; `auto` mode may lower it later from the measured FPS. */
export function detectQuality(info: MachineInfo): QualityLevel {
  const gpu = info.gpu ?? "";
  if (SOFTWARE_GPU.test(gpu)) return "low";
  if (info.mobile) return "low";
  if (STRONG_GPU.test(gpu) && info.cores >= 6) return "high";
  if (WEAK_GPU.test(gpu)) return info.cores >= 8 ? "medium" : "low";
  if (info.cores <= 2 || (info.memoryGb !== null && info.memoryGb <= 2))
    return "low";
  return info.cores >= 8 ? "high" : "medium";
}

const KEY = "office-quality";

export function readQualityChoice(
  storage: Pick<Storage, "getItem"> | null,
): QualityChoice {
  try {
    const saved = storage?.getItem(KEY);
    if (
      saved === "auto" ||
      saved === "high" ||
      saved === "medium" ||
      saved === "low"
    ) {
      return saved;
    }
  } catch {
    // storage unavailable: fall back to automatic
  }
  return "auto";
}

export function writeQualityChoice(
  storage: Pick<Storage, "setItem"> | null,
  choice: QualityChoice,
): void {
  try {
    storage?.setItem(KEY, choice);
  } catch {
    // ignore: the choice just won't persist
  }
}

export function lower(level: QualityLevel): QualityLevel {
  return level === "high" ? "medium" : "low";
}

/** Above 30 agents the scene sheds detail instead of stalling (CA11). */
export const DETAIL_LIMIT = 30;
export const SHADOW_LIMIT = 60;

export function effectivePreset(
  level: QualityLevel,
  agentCount: number,
): QualityPreset {
  let effective = level;
  if (agentCount > DETAIL_LIMIT) effective = lower(effective);
  const preset = PRESETS[effective];
  return agentCount > SHADOW_LIMIT
    ? { ...preset, shadows: false, ao: false, detail: 1 }
    : preset;
}

/** Reads the machine from the browser. */
export function readMachineInfo(gpu: string | null): MachineInfo {
  const nav = typeof navigator === "undefined" ? null : navigator;
  const memory = (nav as (Navigator & { deviceMemory?: number }) | null)
    ?.deviceMemory;
  return {
    gpu,
    cores: nav?.hardwareConcurrency ?? 4,
    memoryGb: typeof memory === "number" ? memory : null,
    mobile: /android|iphone|ipad|mobile/i.test(nav?.userAgent ?? ""),
    pixelRatio: typeof window === "undefined" ? 1 : window.devicePixelRatio,
  };
}
