import type { Agent, ApiKey, RagDocument } from "@/lib/api/types";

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
    requiresApproval: false,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-02T11:30:00.000Z",
    ...overrides,
  };
}

let documentCounter = 0;

export function makeRagDocument(
  overrides: Partial<RagDocument> = {},
): RagDocument {
  documentCounter += 1;
  const n = String(documentCounter).padStart(12, "0");
  return {
    id: `00000000-0000-4000-8000-${n}`,
    name: `Document ${documentCounter}`,
    source: "file",
    type: "pdf",
    sizeBytes: 2048,
    chunks: 3,
    createdAt: "2026-12-14T10:00:00.000Z",
    ...overrides,
  };
}

let apiKeyCounter = 0;

export function makeApiKey(overrides: Partial<ApiKey> = {}): ApiKey {
  apiKeyCounter += 1;
  return {
    id: `00000000-0000-4000-8000-${String(apiKeyCounter).padStart(12, "1")}`,
    name: `Key ${apiKeyCounter}`,
    hint: "alm_...Ab3f",
    status: "active",
    createdAt: "2026-12-14T10:00:00.000Z",
    lastUsedAt: null,
    expiresAt: null,
    revokedAt: null,
    ...overrides,
  };
}
