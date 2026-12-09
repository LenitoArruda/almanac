export type WebhookTriggerConfig = {
  enabled: boolean;
  token: string;
};

export type CronTriggerConfig = {
  enabled: boolean;
  expression: string;
};

export type AgentTrigger = {
  webhook?: WebhookTriggerConfig;
  cron?: CronTriggerConfig;
};

export type AgentRecord = {
  id: string;
  name: string;
  description: string | null;
  instructions: string;
  trigger: AgentTrigger | null;
  createdAt: Date;
  updatedAt: Date;
};

export type AgentResponse = {
  id: string;
  name: string;
  description: string | null;
  instructions: string;
  trigger: AgentTrigger | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateAgentInput = {
  name: string;
  description?: string | null;
  instructions: string;
  trigger?: AgentTriggerInput | null;
};

export type UpdateAgentInput = Partial<CreateAgentInput>;

export type AgentTriggerInput = {
  webhook?: {
    enabled: boolean;
  };
  cron?: {
    enabled: boolean;
    expression: string;
  };
};

export function toAgentResponse(record: AgentRecord): AgentResponse {
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    instructions: record.instructions,
    trigger: record.trigger,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
