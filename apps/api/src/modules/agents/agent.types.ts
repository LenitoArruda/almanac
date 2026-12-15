export type WebhookTriggerConfig = {
  enabled: boolean;
  token: string;
};

export type CronTriggerConfig = {
  enabled: boolean;
  expression: string;
  prompt?: string;
};

export type AgentChainTriggerConfig = {
  enabled: boolean;
  agentId: string;
};

export type AgentTrigger = {
  webhook?: WebhookTriggerConfig;
  cron?: CronTriggerConfig;
  agent?: AgentChainTriggerConfig;
};

export type AgentStatus = 'draft' | 'active';

export type ConversationTurn = {
  role: 'user' | 'assistant';
  content: string;
};

export type ExecutionMode = 'single_shot' | 'loop';

export type AgentRecord = {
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
  requiresApproval: boolean;
  /** Owning account; null only for agents created before accounts existed (spec 016). */
  ownerId: string | null;
  createdAt: Date;
  updatedAt: Date;
};

export type AgentResponse = {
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
  requiresApproval: boolean;
  createdAt: string;
  updatedAt: string;
};

export type CreateAgentInput = {
  name: string;
  description?: string | null;
  instructions: string;
  trigger?: AgentTriggerInput | null;
  model?: string;
  temperature?: number;
  status?: AgentStatus;
  tools?: string[];
  executionMode?: ExecutionMode;
  maxIterations?: number;
  requiresApproval?: boolean;
};

export type UpdateAgentInput = Partial<CreateAgentInput>;

export type AgentTriggerInput = {
  webhook?: {
    enabled: boolean;
  };
  cron?: {
    enabled: boolean;
    expression: string;
    prompt?: string;
  };
  agent?: {
    enabled: boolean;
    agentId: string;
  };
};

export function toAgentResponse(record: AgentRecord): AgentResponse {
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    instructions: record.instructions,
    trigger: record.trigger,
    model: record.model,
    temperature: record.temperature,
    status: record.status,
    tools: record.tools,
    executionMode: record.executionMode,
    maxIterations: record.maxIterations,
    requiresApproval: record.requiresApproval,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
