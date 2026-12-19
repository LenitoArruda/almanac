import request from 'supertest';
import { vi } from 'vitest';
import { createEvalApp, signUpAndLogin, type EvalApp } from './harness.js';

// Shared pieces of the functional flow evals (spec 019, CA1). The flows run
// over HTTP on the real controllers, with the model and every external service
// simulated: the model through `vi.mock('@mastra/core/agent')` in each file, the
// services through `vi.stubGlobal('fetch', ...)`.

export type Account = { cookie: string; id: string };

/** HTTP calls of one signed-in account. */
export function as(env: EvalApp, account: Account) {
  return {
    get: (url: string) =>
      request(env.http()).get(url).set('Cookie', account.cookie),
    post: (url: string) =>
      request(env.http()).post(url).set('Cookie', account.cookie),
    patch: (url: string) =>
      request(env.http()).patch(url).set('Cookie', account.cookie),
    delete: (url: string) =>
      request(env.http()).delete(url).set('Cookie', account.cookie),
  };
}

export type AgentView = {
  id: string;
  name: string;
  instructions: string;
  status: string;
  tools: string[];
  executionMode: string;
  requiresApproval: boolean;
  trigger: {
    webhook?: { token: string; enabled: boolean };
    cron?: { expression: string; enabled: boolean; prompt?: string };
    agent?: { agentId: string; enabled: boolean };
  } | null;
};

export type RunView = {
  id: string;
  status: string;
  state: string | null;
  source: string;
  input: string;
  output: string | null;
  error: string | null;
  iterations: number | null;
  plan: string | null;
  approvalDecision: string | null;
  transitions: {
    to: string;
    reason: string;
    action?: { tool: string; args: unknown };
    observation?: string;
    cache?: string;
  }[];
};

/** A model reply (what `Agent.generate` returns), with the tokens it cost. */
export const say = (text: string, tokens = 20) => ({
  text,
  totalUsage: {
    inputTokens: tokens,
    outputTokens: tokens,
    totalTokens: tokens * 2,
  },
});

/** The loop decision "call this tool". */
export const callTool = (tool: string, args: unknown) =>
  say(JSON.stringify({ action: 'tool', tool, args }));

/** The loop decision "this is the final answer". */
export const finish = (answer: string) =>
  say(JSON.stringify({ action: 'final', answer }));

/** What the model is shown in its n-th call, as one string (messages are flattened). */
export function promptOf(call: unknown[] | undefined): string {
  const input = call?.[0];
  return typeof input === 'string' ? input : JSON.stringify(input);
}

export type Flow = {
  env: EvalApp;
  a: Account;
  api: ReturnType<typeof as>;
  /** Creates an agent of the account; returns its id. */
  createAgent(body?: Record<string, unknown>): Promise<string>;
  history(agentId: string): Promise<RunView[]>;
  close(): Promise<void>;
};

/** Boots the application with one signed-in account. */
export async function bootFlow(
  options: Parameters<typeof createEvalApp>[0] = {},
): Promise<Flow> {
  const env = await createEvalApp({ realRuntime: true, ...options });
  const a = await signUpAndLogin(env, 'flows@example.com');
  const api = as(env, a);
  let counter = 0;
  return {
    env,
    a,
    api,
    async createAgent(body = {}) {
      counter += 1;
      const created = await api
        .post('/agents')
        .send({
          name: `Flow agent ${counter}`,
          instructions: 'You are a helpful assistant for the evals.',
          status: 'active',
          ...body,
        })
        .expect(201);
      return (created.body as AgentView).id;
    },
    async history(agentId) {
      const response = await api.get(`/agents/${agentId}/runs`).expect(200);
      return response.body as RunView[];
    },
    close: async () => {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      await env.close();
    },
  };
}
