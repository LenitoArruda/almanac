import type { Agent } from "@/lib/api/types";

let counter = 0;

export function makeAgent(overrides: Partial<Agent> = {}): Agent {
  counter += 1;
  const n = String(counter).padStart(12, "0");
  return {
    id: `00000000-0000-4000-8000-${n}`,
    name: `Agent ${counter}`,
    description: `Description ${counter}`,
    instructions: "Do the thing.\nThen do the other thing.",
    trigger: null,
    model: "openai/gpt-4.1-mini",
    temperature: 1,
    status: "draft",
    tools: [],
    executionMode: "single_shot",
    maxIterations: 5,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-02T11:30:00.000Z",
    ...overrides,
  };
}
