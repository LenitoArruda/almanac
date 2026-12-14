export type AgentTrigger = {
  webhook?: { enabled: true; token: string };
  cron?: { enabled: true; expression: string; prompt?: string };
  agent?: { enabled: true; agentId: string };
};

export type AgentStatus = "draft" | "active";

export type ExecutionMode = "single_shot" | "loop";

export type Agent = {
  id: string;
  name: string;
  description: string | null;
  instructions: string;
  trigger: AgentTrigger | null;
  model: string;
  temperature: number;
  status: AgentStatus;
  tools: string[];
  executionMode: ExecutionMode;
  maxIterations: number;
  createdAt: string;
  updatedAt: string;
};

export type TriggerInput = {
  webhook?: { enabled: true };
  cron?: { enabled: true; expression: string; prompt?: string };
  agent?: { enabled: true; agentId: string };
};

export type CreateAgentPayload = {
  name: string;
  instructions: string;
  description?: string;
  trigger?: TriggerInput;
  model?: string;
  temperature?: number;
  status?: AgentStatus;
  tools?: string[];
  executionMode?: ExecutionMode;
  maxIterations?: number;
};

export type UpdateAgentPayload = {
  name?: string;
  instructions?: string;
  description?: string | null;
  trigger?: TriggerInput | null;
  model?: string;
  temperature?: number;
  status?: AgentStatus;
  tools?: string[];
  executionMode?: ExecutionMode;
  maxIterations?: number;
};

/** A long-term memory fact the agent saved (spec 012). */
export type MemoryFact = {
  key: string;
  value: string;
  updatedAt: string;
};

export type ToolSummary = {
  id: string;
  name: string;
  description: string;
  parameters: { name: string; type: string; description: string }[];
};

export type RunState =
  | "perceiving"
  | "reasoning"
  | "acting"
  | "observing"
  | "iterating"
  | "achieved"
  | "exhausted"
  | "failed";

export type RunTransition = {
  from: RunState | null;
  to: RunState;
  reason: string;
  at: string;
  iteration: number | null;
  action?: { tool: string; args: unknown };
  observation?: string;
  /** Cache layer that served this step (spec 014); absent when the origin answered. */
  cache?: "redis" | "postgres";
};

export type AgentRun = {
  id: string;
  agentId: string;
  source: "manual" | "webhook" | "cron" | "agent";
  originAgentId: string | null;
  originAgentName: string | null;
  conversationId: string | null;
  status: "running" | "succeeded" | "failed";
  input: string;
  output: string | null;
  error: string | null;
  durationMs: number;
  createdAt: string;
  objective: string | null;
  state: RunState | null;
  iterations: number | null;
  transitions: RunTransition[];
};

export type ConversationTurn = { role: "user" | "assistant"; content: string };

export type RunResult = { output: string };

export type WebhookAck = { accepted: true; agentId: string };

export type RagDocument = {
  id: string;
  name: string;
  source: "text" | "file";
  type: string;
  sizeBytes: number;
  chunks: number;
  createdAt: string;
};

export type RagFileResult =
  | { name: string; status: "ingested"; document: RagDocument }
  | { name: string; status: "rejected" | "failed"; reason: string };
