import { describe, expect, it } from "vitest";
import type { LiveRunState } from "@/lib/api/telemetry";
import { BUBBLE_MAX_CHARS, bubbleOf, clip, sameBubble } from "./speech";

const run = (
  state: LiveRunState,
  over: {
    reason?: string | null;
    action?: string | null;
    blocked?: { stage: "input" | "output"; category: string } | null;
  } = {},
) => ({
  state,
  reason: over.reason ?? null,
  action: over.action ?? null,
  blocked: over.blocked ?? null,
  approval: null,
});

describe("clip", () => {
  it("collapses whitespace and control characters", () => {
    expect(clip("  calling\n\tweb_search \u0007 now  ")).toBe(
      "calling web_search now",
    );
  });

  it("cuts long text with an ellipsis, at the limit", () => {
    const out = clip("x".repeat(500));
    expect([...out]).toHaveLength(BUBBLE_MAX_CHARS);
    expect(out.endsWith("…")).toBe(true);
    expect(clip("short")).toBe("short");
  });

  it("does not split an emoji in half", () => {
    const out = clip("😀".repeat(200), 10);
    expect([...out]).toHaveLength(10);
    expect(out).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
  });
});

describe("bubbleOf", () => {
  it("shows the action and the reason of the step, clipped (CA5)", () => {
    const bubble = bubbleOf(
      run("acting", {
        action: "calling web_search…",
        reason: "r".repeat(300),
      }),
      "active",
    );
    expect(bubble?.primary).toBe("calling web_search…");
    expect([...(bubble?.secondary ?? "")]).toHaveLength(BUBBLE_MAX_CHARS);
    expect(bubble?.tone).toBe("live");
  });

  it("uses the reason alone, or says what the state is, when the step has no action", () => {
    expect(
      bubbleOf(run("reasoning", { reason: "need the price" }), "active"),
    ).toEqual({ primary: "need the price", secondary: null, tone: "live" });
    expect(bubbleOf(run("planning"), "active")?.primary).toMatch(/plan/i);
  });

  it("asks for approval and names the pending action", () => {
    const bubble = bubbleOf(
      run("awaiting_approval", { action: "github.create_issue" }),
      "active",
    );
    expect(bubble?.primary).toBe("Waiting for approval");
    expect(bubble?.secondary).toBe("github.create_issue");
  });

  it("is quiet without a run and for a deactivated agent", () => {
    expect(bubbleOf(null, "active")).toBeNull();
    expect(bubbleOf(null, "inactive")).toBeNull();
    expect(bubbleOf(run("achieved"), "inactive")).toBeNull();
  });

  it("keeps a short dimmed outcome after a run, never the content (blocked shows only the category)", () => {
    const done = bubbleOf(run("achieved", { action: "secret-ish" }), "active");
    expect(done).toEqual({
      primary: "Goal achieved",
      secondary: null,
      tone: "final",
    });
    const blocked = bubbleOf(
      run("blocked", { blocked: { stage: "input", category: "pii" } }),
      "active",
    );
    expect(blocked?.primary).toBe("Blocked by a guardrail (pii)");
    expect(blocked?.tone).toBe("final");
  });
});

describe("sameBubble", () => {
  it("compares words and tone", () => {
    const a = { primary: "x", secondary: null, tone: "live" as const };
    expect(sameBubble(a, { ...a })).toBe(true);
    expect(sameBubble(a, { ...a, tone: "final" })).toBe(false);
    expect(sameBubble(a, null)).toBe(false);
    expect(sameBubble(null, null)).toBe(true);
  });
});
