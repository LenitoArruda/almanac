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
  /** Runs plan first and wait for a human to approve it (spec 015). */
  requiresApproval: boolean;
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
  requiresApproval?: boolean;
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
  requiresApproval?: boolean;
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
  | "planning"
  | "awaiting_approval"
  | "rejected"
  | "perceiving"
  | "reasoning"
  | "acting"
  | "observing"
  | "iterating"
  | "achieved"
  | "exhausted"
  | "failed"
  | "blocked";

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
  /** The model reply of this step was cut by the output token limit (spec 017). */
  truncated?: boolean;
};

export type AgentRun = {
  id: string;
  agentId: string;
  source: "manual" | "webhook" | "cron" | "agent" | "chat";
  originAgentId: string | null;
  originAgentName: string | null;
  conversationId: string | null;
  status:
    | "running"
    | "succeeded"
    | "failed"
    | "awaiting_approval"
    | "rejected"
    | "blocked";
  input: string;
  output: string | null;
  error: string | null;
  durationMs: number;
  createdAt: string;
  objective: string | null;
  state: RunState | null;
  iterations: number | null;
  transitions: RunTransition[];
  /** Plan written before a run that needs approval (spec 015). */
  plan: string | null;
  approvalDecision: "approved" | "rejected" | null;
  decidedAt: string | null;
  rejectionReason: string | null;
  /**
   * Tokens the run consumed (spec 017). Absent or null for runs from before the
   * limits existed; `tokensEstimated` means the provider gave no count.
   */
  inputTokens?: number | null;
  outputTokens?: number | null;
  tokensEstimated?: boolean | null;
  /** Some generation of the run was cut by the output token limit. */
  outputTruncated?: boolean | null;
  /**
   * Set only for runs a guardrail blocked (spec 018): where (`input` or
   * `output`) and why. The blocked content is never stored.
   */
  blockedStage?: "input" | "output" | null;
  blockedCategory?: string | null;
};

export type ConversationTurn = { role: "user" | "assistant"; content: string };

export type RunOutput = { output: string };

/** `POST /run` of an agent that requires approval: the run waits for a decision. */
export type RunPending = {
  runId: string;
  status: "awaiting_approval";
  plan: string;
};

export type RunResult = RunOutput | RunPending;

export function isRunPending(result: RunResult): result is RunPending {
  return "status" in result;
}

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

export type AuthUser = {
  id: string;
  email: string;
};

export type ApiKeyStatus = "active" | "revoked" | "expired";

/** An API key as listed: never carries the secret (spec 025). */
export type ApiKey = {
  id: string;
  name: string;
  hint: string;
  status: ApiKeyStatus;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
};

/** The create response: the only time the full key is returned. */
export type CreatedApiKey = ApiKey & { key: string };
