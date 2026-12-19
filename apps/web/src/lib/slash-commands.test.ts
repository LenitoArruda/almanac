import { describe, expect, it } from "vitest";
import {
  commandText,
  filterAgents,
  promptAfterCommand,
  slashQuery,
} from "@/lib/slash-commands";

const agents = [
  { id: "1", name: "Code Reviewer", description: null },
  { id: "2", name: "Análise de Dados", description: "numbers" },
  { id: "3", name: "Writer", description: null },
];

describe("slash commands helpers (spec 041)", () => {
  it("opens only for a leading slash", () => {
    expect(slashQuery("/")).toBe("");
    expect(slashQuery("/rev")).toBe("rev");
    expect(slashQuery("see /etc/hosts")).toBeNull();
    expect(slashQuery("hello")).toBeNull();
    expect(slashQuery("/a\nb")).toBeNull();
  });

  it("filters ignoring case and accents, by any part of the name (CA2)", () => {
    expect(filterAgents(agents, "")).toHaveLength(3);
    expect(filterAgents(agents, "REV").map((a) => a.id)).toEqual(["1"]);
    expect(filterAgents(agents, "analise").map((a) => a.id)).toEqual(["2"]);
    expect(filterAgents(agents, "de  dados").map((a) => a.id)).toEqual(["2"]);
    expect(filterAgents(agents, "zzz")).toEqual([]);
  });

  it("reads the prompt after the command and drops the choice when it is edited (CA10)", () => {
    const agent = agents[0]!;
    expect(commandText(agent)).toBe("/Code Reviewer ");
    expect(promptAfterCommand("/Code Reviewer review this", agent)).toBe(
      "review this",
    );
    expect(promptAfterCommand("/Code Reviewer ", agent)).toBe("");
    expect(promptAfterCommand("/Code Reviewer", agent)).toBe("");
    expect(promptAfterCommand("/Code Review", agent)).toBeNull();
    expect(promptAfterCommand("/Code Reviewerx hi", agent)).toBeNull();
    expect(promptAfterCommand("/Code Reviewer hi", null)).toBeNull();
  });
});
