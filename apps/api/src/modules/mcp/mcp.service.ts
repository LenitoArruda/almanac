import {
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { AgentsService } from '../agents/agents.service.js';
import { ACCOUNTS_STORE, type AccountsStore } from '../auth/auth.types.js';
import { registerAgentTools } from './agents.mcp-tools.js';
import { MCP_CONFIG, type McpConfig } from './mcp.config.js';

@Injectable()
export class McpService {
  /* eslint-disable no-dupe-args, no-redeclare --
     False positive: each `@Inject(...)` parameter decorator is read as a repeated
     parameter named `Inject`. It is how Nest injects by token. */
  constructor(
    private readonly agents: AgentsService,
    @Inject(ACCOUNTS_STORE) private readonly accounts: AccountsStore,
    @Inject(MCP_CONFIG) private readonly config: McpConfig,
  ) {}
  /* eslint-enable no-dupe-args, no-redeclare */

  get enabled(): boolean {
    return this.config.accountEmail !== null;
  }

  /** A fresh server per request (stateless transport). */
  createServer(): McpServer {
    if (!this.enabled) throw new NotFoundException();
    const server = new McpServer({ name: 'almanac-agents', version: '1.0.0' });
    registerAgentTools(server, {
      agents: this.agents,
      resolveAccountId: () => this.resolveAccountId(),
    });
    return server;
  }

  private async resolveAccountId(): Promise<string> {
    const email = this.config.accountEmail;
    const account = email ? await this.accounts.findByEmail(email) : null;
    if (!account) {
      // Do not echo the configured address back to the client.
      throw new ServiceUnavailableException(
        'The MCP account is not available. Ask the platform administrator to check the MCP configuration.',
      );
    }
    return account.id;
  }
}
