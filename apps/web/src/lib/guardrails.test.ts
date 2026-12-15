import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/client";
import { describeBlock, describeGuardrailError } from "./guardrails";

describe("describeBlock", () => {
  it("names the stage and the category and says what was not done", () => {
    expect(
      describeBlock({ blockedStage: "input", blockedCategory: "credentials" }),
    ).toEqual({
      stage: "Input guardrail",
      category: "Credentials",
      explanation:
        "Nothing was sent to the model and the content was not stored.",
    });
    expect(
      describeBlock({ blockedStage: "output", blockedCategory: "agent_rule" }),
    ).toMatchObject({
      stage: "Output guardrail",
      category: "Agent rule",
      explanation: expect.stringContaining("not delivered"),
    });
  });

  it("falls back to neutral labels for missing or unknown values", () => {
    expect(
      describeBlock({ blockedStage: null, blockedCategory: null }),
    ).toMatchObject({ stage: "Guardrail", category: "Not specified" });
  });
});

describe("describeGuardrailError", () => {
  const error = (status: number, serverMessage: string | null = null) =>
    new ApiError({ status, kind: "http", message: "x", serverMessage });

  it("shows the generic message of the 422 and nothing for other errors", () => {
    expect(
      describeGuardrailError(
        error(422, "Your request was blocked by the platform guardrails."),
      ),
    ).toBe("Your request was blocked by the platform guardrails.");
    expect(describeGuardrailError(error(422))).toMatch(/blocked/);
    expect(describeGuardrailError(error(400))).toBeNull();
    expect(describeGuardrailError(new Error("x"))).toBeNull();
  });
});
