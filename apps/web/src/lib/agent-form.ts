import { z } from "zod";
import type {
  Agent,
  AgentStatus,
  ExecutionMode,
  CreateAgentPayload,
  TriggerInput,
  UpdateAgentPayload,
} from "@/lib/api/types";

export type AgentFormValues = {
  name: string;
  description: string;
  instructions: string;
  model: string;
  temperature: string;
  status: AgentStatus;
  tools: string[];
  executionMode: ExecutionMode;
  maxIterations: string;
  requiresApproval: boolean;
  webhookEnabled: boolean;
  cronEnabled: boolean;
  cronExpression: string;
  cronPrompt: string;
  agentTriggerEnabled: boolean;
  agentTargetId: string;
};

export const DEFAULT_MODEL = "openai/gpt-4o-mini";

export const emptyFormValues: AgentFormValues = {
  name: "",
  description: "",
  instructions: "",
  model: DEFAULT_MODEL,
  temperature: "1",
  status: "draft",
  tools: [],
  executionMode: "single_shot",
  maxIterations: "5",
  requiresApproval: false,
  webhookEnabled: false,
  cronEnabled: false,
  cronExpression: "",
  cronPrompt: "",
  agentTriggerEnabled: false,
  agentTargetId: "",
};

export function valuesFromAgent(agent: Agent): AgentFormValues {
  return {
    name: agent.name,
    description: agent.description ?? "",
    instructions: agent.instructions,
    model: agent.model,
    temperature: String(agent.temperature),
    status: agent.status,
    tools: agent.tools,
    executionMode: agent.executionMode,
    maxIterations: String(agent.maxIterations),
    requiresApproval: agent.requiresApproval,
    webhookEnabled: Boolean(agent.trigger?.webhook?.enabled),
    cronEnabled: Boolean(agent.trigger?.cron?.enabled),
    cronExpression: agent.trigger?.cron?.expression ?? "",
    cronPrompt: agent.trigger?.cron?.prompt ?? "",
    agentTriggerEnabled: Boolean(agent.trigger?.agent?.enabled),
    agentTargetId: agent.trigger?.agent?.agentId ?? "",
  };
}

export const agentFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Name is required.")
      .max(120, "Name must be at most 120 characters."),
    description: z
      .string()
      .trim()
      .max(2000, "Description must be at most 2000 characters."),
    instructions: z
      .string()
      .trim()
      .min(1, "System prompt is required.")
      .max(20000, "System prompt must be at most 20000 characters."),
    model: z
      .string()
      .trim()
      .min(1, "Model is required.")
      .max(120, "Model must be at most 120 characters."),
    temperature: z.string(),
    status: z.enum(["draft", "active"]),
    tools: z.array(z.string()),
    executionMode: z.enum(["single_shot", "loop"]),
    maxIterations: z.string(),
    requiresApproval: z.boolean(),
    webhookEnabled: z.boolean(),
    cronEnabled: z.boolean(),
    cronExpression: z.string(),
    cronPrompt: z
      .string()
      .trim()
      .max(20000, "Schedule prompt must be at most 20000 characters."),
    agentTriggerEnabled: z.boolean(),
    agentTargetId: z.string(),
  })
  .superRefine((value, ctx) => {
    const temperature = Number(value.temperature);
    if (
      value.temperature.trim() === "" ||
      !Number.isFinite(temperature) ||
      temperature < 0 ||
      temperature > 2
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["temperature"],
        message: "Temperature must be a number between 0 and 2.",
      });
    }
    const iterations = Number(value.maxIterations);
    if (
      value.executionMode === "loop" &&
      (value.maxIterations.trim() === "" ||
        !Number.isInteger(iterations) ||
        iterations < 1 ||
        iterations > 10)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["maxIterations"],
        message: "Max iterations must be a whole number between 1 and 10.",
      });
    }
    if (value.agentTriggerEnabled && !value.agentTargetId) {
      ctx.addIssue({
        code: "custom",
        path: ["agentTargetId"],
        message: "Select the agent to run when this one finishes.",
      });
    }
    if (!value.cronEnabled) return;
    const fields = value.cronExpression.trim().split(/\s+/).filter(Boolean);
    if (fields.length < 5 || fields.length > 6) {
      ctx.addIssue({
        code: "custom",
        path: ["cronExpression"],
        message: "Enter a cron expression with 5 or 6 fields.",
      });
    }
  });

function toTriggerInput(values: AgentFormValues): TriggerInput | null {
  const trigger: TriggerInput = {};
  if (values.webhookEnabled) trigger.webhook = { enabled: true };
  if (values.cronEnabled) {
    trigger.cron = { enabled: true, expression: values.cronExpression.trim() };
    const prompt = values.cronPrompt.trim();
    if (prompt) trigger.cron.prompt = prompt;
  }
  if (values.agentTriggerEnabled && values.agentTargetId) {
    trigger.agent = { enabled: true, agentId: values.agentTargetId };
  }
  return trigger.webhook || trigger.cron || trigger.agent ? trigger : null;
}

export function buildCreatePayload(
  values: AgentFormValues,
): CreateAgentPayload {
  const payload: CreateAgentPayload = {
    name: values.name.trim(),
    instructions: values.instructions.trim(),
    model: values.model.trim(),
    temperature: Number(values.temperature),
    status: values.status,
  };
  const description = values.description.trim();
  if (description) payload.description = description;
  if (values.tools.length > 0) payload.tools = values.tools;
  if (values.requiresApproval) payload.requiresApproval = true;
  if (values.executionMode === "loop") {
    payload.executionMode = "loop";
    payload.maxIterations = Number(values.maxIterations);
  }
  const trigger = toTriggerInput(values);
  if (trigger) payload.trigger = trigger;
  return payload;
}

function triggerSignature(values: AgentFormValues): string {
  return JSON.stringify([
    values.webhookEnabled,
    values.cronEnabled,
    values.cronEnabled ? values.cronExpression.trim() : "",
    values.cronEnabled ? values.cronPrompt.trim() : "",
    values.agentTriggerEnabled,
    values.agentTriggerEnabled ? values.agentTargetId : "",
  ]);
}

/**
 * Builds the PATCH body: only changed top-level fields; if any trigger control
 * changed, the complete desired `trigger` object (the API replaces it whole,
 * and `null` is the only way to clear every trigger). Returns `null` when
 * nothing changed, so no request needs to be sent.
 */
export function buildUpdatePayload(
  initial: AgentFormValues,
  current: AgentFormValues,
): UpdateAgentPayload | null {
  const payload: UpdateAgentPayload = {};

  if (current.name.trim() !== initial.name.trim()) {
    payload.name = current.name.trim();
  }
  if (current.instructions.trim() !== initial.instructions.trim()) {
    payload.instructions = current.instructions.trim();
  }
  if (current.description.trim() !== initial.description.trim()) {
    payload.description = current.description.trim() || null;
  }
  if (current.model.trim() !== initial.model.trim()) {
    payload.model = current.model.trim();
  }
  if (Number(current.temperature) !== Number(initial.temperature)) {
    payload.temperature = Number(current.temperature);
  }
  if (current.status !== initial.status) {
    payload.status = current.status;
  }
  if ([...initial.tools].sort().join() !== [...current.tools].sort().join()) {
    payload.tools = current.tools;
  }
  if (current.executionMode !== initial.executionMode) {
    payload.executionMode = current.executionMode;
  }
  if (
    current.executionMode === "loop" &&
    Number(current.maxIterations) !== Number(initial.maxIterations)
  ) {
    payload.maxIterations = Number(current.maxIterations);
  }
  if (current.requiresApproval !== initial.requiresApproval) {
    payload.requiresApproval = current.requiresApproval;
  }
  if (triggerSignature(initial) !== triggerSignature(current)) {
    payload.trigger = toTriggerInput(current);
  }

  return Object.keys(payload).length > 0 ? payload : null;
}

export type FormFieldName = keyof AgentFormValues;

/** Maps an API validation path to a form field. */
export function fieldForApiPath(
  path: string,
): FormFieldName | "trigger" | null {
  if (path === "name") return "name";
  if (path === "description") return "description";
  if (path === "instructions") return "instructions";
  if (path === "model") return "model";
  if (path === "temperature") return "temperature";
  if (path === "status") return "status";
  if (path === "tools") return "tools";
  if (path === "executionMode") return "executionMode";
  if (path === "maxIterations") return "maxIterations";
  if (path === "requiresApproval") return "requiresApproval";
  if (path === "trigger.cron.prompt") return "cronPrompt";
  if (path.startsWith("trigger.agent")) return "agentTargetId";
  if (path.startsWith("trigger.cron")) return "cronExpression";
  if (path.startsWith("trigger")) return "trigger";
  return null;
}
