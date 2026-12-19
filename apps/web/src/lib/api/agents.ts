import { apiRequest } from "./client";
import type {
  Agent,
  AgentRun,
  ConversationTurn,
  CreateAgentPayload,
  MemoryFact,
  RunOutput,
  RunResult,
  ToolSummary,
  UpdateAgentPayload,
  WebhookAck,
} from "./types";

export const listAgents = () => apiRequest<Agent[]>("GET", "/agents");

export const getAgent = (id: string) =>
  apiRequest<Agent>("GET", `/agents/${encodeURIComponent(id)}`);

export const createAgent = (payload: CreateAgentPayload) =>
  apiRequest<Agent>("POST", "/agents", payload);

export const updateAgent = (id: string, payload: UpdateAgentPayload) =>
  apiRequest<Agent>("PATCH", `/agents/${encodeURIComponent(id)}`, payload);

export const runAgent = (
  id: string,
  input: string,
  history: ConversationTurn[] = [],
  conversationId?: string,
) =>
  apiRequest<RunResult>("POST", `/agents/${encodeURIComponent(id)}/run`, {
    input,
    ...(history.length > 0 ? { history } : {}),
    ...(conversationId ? { conversationId } : {}),
  });

export const approveRun = (id: string, runId: string) =>
  apiRequest<RunOutput>(
    "POST",
    `/agents/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}/approve`,
  );

export const rejectRun = (id: string, runId: string, reason?: string) =>
  apiRequest<{ status: "rejected" }>(
    "POST",
    `/agents/${encodeURIComponent(id)}/runs/${encodeURIComponent(runId)}/reject`,
    reason ? { reason } : {},
  );

export const listAgentRuns = (id: string) =>
  apiRequest<AgentRun[]>("GET", `/agents/${encodeURIComponent(id)}/runs`);

export const listAgentMemory = (id: string) =>
  apiRequest<MemoryFact[]>("GET", `/agents/${encodeURIComponent(id)}/memory`);

export const listTools = () => apiRequest<ToolSummary[]>("GET", "/tools");

export const deleteAgent = (id: string) =>
  apiRequest<void>("DELETE", `/agents/${encodeURIComponent(id)}`);

export const sendWebhookTest = (token: string, payload: unknown) =>
  apiRequest<WebhookAck>(
    "POST",
    `/webhooks/agents/${encodeURIComponent(token)}`,
    payload,
    // Public endpoint authenticated by its token, not by the session.
    { expireSessionOn401: false },
  );
