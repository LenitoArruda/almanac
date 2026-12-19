import type { LiveAgentStatus, LiveRunState } from "@/lib/api/telemetry";
import { isTerminal, type RunLive } from "@/lib/live-agents";

/**
 * How a robot looks for each state (spec 027, CA2), pure: the engine draws it.
 * Every appearance has its own glyph (floating icon), pose and face, so none
 * depends on colour alone.
 */

export type AppearanceKey = LiveRunState | "idle" | "asleep";

export type GlyphId =
  | "zzz"
  | "ring"
  | "power"
  | "list"
  | "hourglass"
  | "cross"
  | "eye"
  | "dots"
  | "bolt"
  | "lens"
  | "loop"
  | "check"
  | "battery"
  | "alert"
  | "ban";

export type PoseId =
  | "sleep"
  | "idle"
  | "wake"
  | "plan"
  | "wave"
  | "reject"
  | "scan"
  | "think"
  | "type"
  | "lean"
  | "sway"
  | "cheer"
  | "slump"
  | "tremble"
  | "cross";

export type FaceId =
  | "closed"
  | "calm"
  | "open"
  | "focus"
  | "wait"
  | "sad"
  | "wide"
  | "think"
  | "happy"
  | "tired"
  | "x"
  | "stern";

export type Appearance = {
  key: AppearanceKey;
  /** Short text, also the accessible name of the state. */
  label: string;
  /** Accent colour (0xRRGGBB) of the glyph plate, the screen and the antenna. */
  color: number;
  glyph: GlyphId;
  pose: PoseId;
  face: FaceId;
  /** The state is moving (a run is in progress): the engine adds glow and motion. */
  active: boolean;
};

const make = (
  key: AppearanceKey,
  label: string,
  color: number,
  glyph: GlyphId,
  pose: PoseId,
  face: FaceId,
  active = false,
): Appearance => ({ key, label, color, glyph, pose, face, active });

export const APPEARANCES: Record<AppearanceKey, Appearance> = {
  asleep: make("asleep", "Asleep", 0x6b7a99, "zzz", "sleep", "closed"),
  idle: make("idle", "Idle", 0x5fa8a0, "ring", "idle", "calm"),
  starting: make(
    "starting",
    "Starting",
    0x4c9be8,
    "power",
    "wake",
    "open",
    true,
  ),
  planning: make(
    "planning",
    "Planning",
    0x6f86f0,
    "list",
    "plan",
    "focus",
    true,
  ),
  awaiting_approval: make(
    "awaiting_approval",
    "Awaiting approval",
    0xf2b134,
    "hourglass",
    "wave",
    "wait",
  ),
  rejected: make("rejected", "Rejected", 0xe0794a, "cross", "reject", "sad"),
  perceiving: make(
    "perceiving",
    "Perceiving",
    0x35c2d6,
    "eye",
    "scan",
    "wide",
    true,
  ),
  reasoning: make(
    "reasoning",
    "Reasoning",
    0xa66cf0,
    "dots",
    "think",
    "think",
    true,
  ),
  acting: make("acting", "Acting", 0x3ed07a, "bolt", "type", "focus", true),
  observing: make(
    "observing",
    "Observing",
    0x3aa6f0,
    "lens",
    "lean",
    "wide",
    true,
  ),
  iterating: make(
    "iterating",
    "Iterating",
    0x8c7cf0,
    "loop",
    "sway",
    "focus",
    true,
  ),
  achieved: make("achieved", "Achieved", 0x34c759, "check", "cheer", "happy"),
  exhausted: make(
    "exhausted",
    "Exhausted",
    0xb88a3a,
    "battery",
    "slump",
    "tired",
  ),
  failed: make("failed", "Failed", 0xf0463c, "alert", "tremble", "x"),
  blocked: make("blocked", "Blocked", 0xc2307a, "ban", "cross", "stern"),
};

/**
 * The appearance of an agent: only a run in progress is "working". Without one
 * (no run, or a finished run: the result stays in the detail panel and the Run
 * history) an active agent is idle and passes the time on the idle routine of
 * spec 037 (eating in the kitchen, napping at its desk), while an inactive
 * (deactivated) agent sleeps seated in its chair, with "Zzz" (spec 035), and
 * never enters the routine.
 */
export function appearanceOf(
  run: Pick<RunLive, "state"> | null,
  status: LiveAgentStatus,
): Appearance {
  if (run && !isTerminal(run.state)) return APPEARANCES[run.state];
  return status === "inactive" ? APPEARANCES.asleep : APPEARANCES.idle;
}

export const cssColor = (color: number) =>
  `#${color.toString(16).padStart(6, "0")}`;
