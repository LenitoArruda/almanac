/** An active agent as the router sees it: a label, a name and a short description (spec 040). */
export type RoutableAgent = {
  id: string;
  name: string;
  description: string;
};

export type RouterTurn = { role: 'user' | 'assistant'; content: string };

export type RouterRequest = {
  prompt: string;
  history: readonly RouterTurn[];
  agents: readonly RoutableAgent[];
};

/** Chooses which agent handles a request; `null` means none of them fits. */
export interface AgentRouter {
  choose(request: RouterRequest): Promise<string | null>;
}

export const AGENT_ROUTER = Symbol('AGENT_ROUTER');

/** The router could not decide (provider down, timeout, missing key, malformed answer). */
export class RouterUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('The agent router is unavailable', { cause });
    this.name = 'RouterUnavailableError';
  }
}

export type ChatErrorCode =
  | 'invalid_request'
  | 'blocked'
  | 'rate_limited'
  | 'router_unavailable'
  | 'run_failed';

/** Events of the `POST /chat` stream, one SSE message each (the SSE event name is `type`). */
export type ChatEvent =
  | { type: 'routing' }
  | {
      type: 'agent';
      agentId: string;
      name: string;
      /** Who picked the agent: the router, or the user through a slash command (spec 041). */
      chosenBy: 'router' | 'user';
    }
  | { type: 'none'; reason: 'no_agents' | 'no_match' | 'agent_unavailable' }
  | { type: 'chunk'; text: string }
  | { type: 'approval'; agentId: string; runId: string; plan: string }
  | { type: 'error'; code: ChatErrorCode; message: string }
  | { type: 'done' };
