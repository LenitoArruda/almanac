import { Injectable } from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AgentsService } from '../agents/agents.service.js';
import { registerAgentTools } from './agents.mcp-tools.js';

@Injectable()
export class McpService {
  constructor(private readonly agents: AgentsService) {}

  /**
   * A fresh server per request (stateless transport), acting for the account
   * of the API key that authenticated the request (spec 025).
   */
  createServer(accountId: string): McpServer {
    const server = new McpServer({ name: 'almanac-agents', version: '1.0.0' });
    registerAgentTools(server, {
      agents: this.agents,
      resolveAccountId: () => Promise.resolve(accountId),
    });
    return server;
  }
}
