import { HttpException, Logger } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  createAgentSchema,
  updateAgentSchema,
} from '../agents/agent.schema.js';
import type { AgentResponse } from '../agents/agent.types.js';

/** The part of `AgentsService` the MCP tools use. */
export interface AgentsPort {
  findAll(accountId: string): Promise<AgentResponse[]>;
  create(accountId: string, payload: unknown): Promise<AgentResponse>;
  update(
    accountId: string,
    id: string,
    payload: unknown,
  ): Promise<AgentResponse>;
}

export type AgentToolsDeps = {
  agents: AgentsPort;
  /** Account the server acts for; throws when it is not configured or does not exist. */
  resolveAccountId: () => Promise<string>;
  logger?: Pick<Logger, 'log' | 'warn'>;
};

const createInput = z.object(createAgentSchema.shape).strict();
const updateInput = z
  .object({
    id: z.string().trim().min(1).describe('Identifier of the agent to update'),
    ...updateAgentSchema.shape,
  })
  .strict();

/** The webhook token is a secret: it never leaves through the MCP (spec 024, CA4). */
export function toMcpAgent(agent: AgentResponse): AgentResponse {
  const webhook = agent.trigger?.webhook;
  if (!agent.trigger || !webhook) return agent;
  const { token: _token, ...rest } = webhook;
  return {
    ...agent,
    trigger: { ...agent.trigger, webhook: rest as typeof webhook },
  };
}

function ok(value: unknown): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    structuredContent: Array.isArray(value)
      ? { agents: value }
      : { agent: value },
  };
}

function fail(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

/** A readable message for the assistant; never a stack, SQL or internal detail (CA15). */
export function describeError(error: unknown): string {
  if (error instanceof HttpException) {
    const body = error.getResponse();
    if (typeof body === 'string') return body;
    const { message, errors } = body as {
      message?: unknown;
      errors?: { path?: string; message?: string }[];
    };
    const head = typeof message === 'string' ? message : error.message;
    if (Array.isArray(errors) && errors.length > 0) {
      const lines = errors.map(
        (issue) =>
          `- ${issue.path || '(payload)'}: ${issue.message ?? 'invalid'}`,
      );
      return `${head}:\n${lines.join('\n')}`;
    }
    return head;
  }
  return 'Internal error: the operation could not be completed.';
}

export function registerAgentTools(
  server: McpServer,
  deps: AgentToolsDeps,
): void {
  const log = deps.logger ?? new Logger('Mcp');

  const run = async (
    tool: string,
    action: (accountId: string) => Promise<unknown>,
    agentId?: string,
  ): Promise<CallToolResult> => {
    try {
      const accountId = await deps.resolveAccountId();
      const value = await action(accountId);
      log.log(
        `mcp tool=${tool} result=ok${agentId ? ` agent=${agentId}` : ''}`,
      );
      return ok(value);
    } catch (error) {
      const status = error instanceof HttpException ? error.getStatus() : 500;
      log.warn(`mcp tool=${tool} result=error status=${status}`);
      return fail(describeError(error));
    }
  };

  server.registerTool(
    'list_agents',
    {
      title: 'List agents',
      description:
        'Lists every agent of the platform account (id, name, description, instructions, model, temperature, status, tools, execution mode, approval and trigger). Read only.',
      inputSchema: z.object({}).strict(),
      annotations: { readOnlyHint: true },
    },
    () =>
      run('list_agents', async (accountId) =>
        (await deps.agents.findAll(accountId)).map(toMcpAgent),
      ),
  );

  server.registerTool(
    'create_agent',
    {
      title: 'Create agent',
      description:
        'Creates a new agent. `name` (unique) and `instructions` (system prompt) are required; everything else is optional. The agent is saved and can then be seen in the web console. Fails if the name already exists.',
      inputSchema: createInput,
    },
    (args) =>
      run('create_agent', async (accountId) =>
        toMcpAgent(await deps.agents.create(accountId, args)),
      ),
  );

  server.registerTool(
    'update_agent',
    {
      title: 'Update agent',
      description:
        'Updates an existing agent by `id`. Send only the fields to change; the others stay as they are. Changing `trigger` replaces the previous trigger configuration. Use list_agents to find the id.',
      inputSchema: updateInput,
    },
    ({ id, ...changes }) =>
      run(
        'update_agent',
        async (accountId) =>
          toMcpAgent(await deps.agents.update(accountId, id, changes)),
        id,
      ),
  );
}
