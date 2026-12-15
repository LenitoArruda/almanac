import {
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  approveRun,
  createAgent,
  deleteAgent,
  getAgent,
  listAgentMemory,
  listAgentRuns,
  listAgents,
  listTools,
  rejectRun,
  runAgent,
  sendWebhookTest,
  updateAgent,
} from "@/lib/api/agents";
import type {
  Agent,
  ConversationTurn,
  CreateAgentPayload,
  UpdateAgentPayload,
} from "@/lib/api/types";
import { isUuid } from "@/lib/format";

export const agentKeys = {
  all: ["agents"] as const,
  list: () => ["agents", "list"] as const,
  detail: (id: string) => ["agents", "detail", id] as const,
  runs: (id: string) => ["agents", "runs", id] as const,
  memory: (id: string) => ["agents", "memory", id] as const,
};

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, refetchOnWindowFocus: false, staleTime: 15_000 },
      mutations: { retry: false },
    },
  });
}

export function useAgents() {
  return useQuery({ queryKey: agentKeys.list(), queryFn: listAgents });
}

/** A malformed id can never exist: skip the request and let the page show "not found". */
export function useAgent(id: string | undefined) {
  const valid = id !== undefined && isUuid(id);
  return useQuery({
    queryKey: agentKeys.detail(id ?? ""),
    queryFn: () => getAgent(id as string),
    enabled: valid,
  });
}

export function useCreateAgent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateAgentPayload) => createAgent(payload),
    onSuccess: (agent: Agent) => {
      client.setQueryData(agentKeys.detail(agent.id), agent);
      return client.invalidateQueries({ queryKey: agentKeys.list() });
    },
  });
}

export function useUpdateAgent(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdateAgentPayload) => updateAgent(id, payload),
    onSuccess: (agent: Agent) => {
      client.setQueryData(agentKeys.detail(id), agent);
      return client.invalidateQueries({ queryKey: agentKeys.list() });
    },
  });
}

export function useDeleteAgent(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => deleteAgent(id),
    onSettled: async (_data, error) => {
      // 204 and 404 both mean the agent is gone: refresh the list either way.
      if (!error || (error as { status?: number }).status === 404) {
        client.removeQueries({ queryKey: agentKeys.detail(id) });
        await client.invalidateQueries({ queryKey: agentKeys.list() });
      }
    },
  });
}

export function useTools() {
  return useQuery({
    queryKey: ["tools"],
    queryFn: listTools,
    staleTime: 5 * 60_000,
  });
}

export function useAgentRuns(id: string) {
  return useQuery({
    queryKey: agentKeys.runs(id),
    queryFn: () => listAgentRuns(id),
    staleTime: 0,
  });
}

export function useAgentMemory(id: string) {
  return useQuery({
    queryKey: agentKeys.memory(id),
    queryFn: () => listAgentMemory(id),
    staleTime: 0,
  });
}

export function useRunAgent(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({
      input,
      history,
      conversationId,
    }: {
      input: string;
      history?: ConversationTurn[];
      conversationId?: string;
    }) => runAgent(id, input, history, conversationId),
    // Both successes and failures are recorded in the history.
    onSettled: () => client.invalidateQueries({ queryKey: agentKeys.runs(id) }),
  });
}

/** Approves a run waiting for approval; the run executes and the answer comes back. */
export function useApproveRun(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) => approveRun(id, runId),
    onSettled: () => client.invalidateQueries({ queryKey: agentKeys.runs(id) }),
  });
}

export function useRejectRun(id: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ runId, reason }: { runId: string; reason?: string }) =>
      rejectRun(id, runId, reason),
    onSettled: () => client.invalidateQueries({ queryKey: agentKeys.runs(id) }),
  });
}

export function useWebhookTest() {
  return useMutation({
    mutationFn: ({ token, payload }: { token: string; payload: unknown }) =>
      sendWebhookTest(token, payload),
  });
}
