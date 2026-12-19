import { describe, expect, it } from "vitest";
import { detectOrigin } from "./origin.js";

const footer = (name: string, id: string) =>
  `Body text\n\n---\nCreated by agent "${name}" (${id}) with the Almanac github.create_issue tool.\n`;

describe("detectOrigin", () => {
  it("reads the footer of the github.create_issue tool (spec 020)", () => {
    expect(
      detectOrigin({
        body: footer("Triage bot", "agent-1"),
        labels: ["almanac-agent"],
      }),
    ).toEqual({ kind: "agent", agentName: "Triage bot", agentId: "agent-1" });
  });

  it("falls back to the origin label", () => {
    expect(
      detectOrigin({ body: "no footer", labels: ["Almanac-Agent"] }),
    ).toEqual({
      kind: "agent",
      agentName: "unknown",
      agentId: "unknown",
    });
  });

  it("honors a custom label", () => {
    expect(
      detectOrigin({ body: "x", labels: ["bot-made"] }, "bot-made").kind,
    ).toBe("agent");
  });

  it("treats everything else as human", () => {
    expect(detectOrigin({ body: "Please fix it", labels: ["bug"] })).toEqual({
      kind: "human",
    });
  });
});
