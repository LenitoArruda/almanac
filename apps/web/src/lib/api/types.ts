export type AgentTrigger = {
  webhook?: { enabled: true; token: string };
  cron?: { enabled: true; expression: string; prompt?: string };
};

export type AgentStatus = "draft" | "active";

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
  createdAt: string;
  updatedAt: string;
};

export type TriggerInput = {
  webhook?: { enabled: true };
  cron?: { enabled: true; expression: string; prompt?: string };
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
};

export type ToolSummary = {
  id: string;
  name: string;
  description: string;
  parameters: { name: string; type: string; description: string }[];
};

export type AgentRun = {
  id: string;
  agentId: string;
  source: "manual" | "webhook" | "cron";
  status: "succeeded" | "failed";
  input: string;
  output: string | null;
  error: string | null;
  durationMs: number;
  createdAt: string;
};

export type RunResult = { output: string };

export type WebhookAck = { accepted: true; agentId: string };
