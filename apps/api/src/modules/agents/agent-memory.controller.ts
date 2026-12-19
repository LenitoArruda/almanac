import { Controller, Get, Param } from '@nestjs/common';
import type { MemoryFact } from './agent-memory.repository.js';
import { AgentMemoryService } from './agent-memory.service.js';
import { AgentsService } from './agents.service.js';
import { CurrentAccount } from '../auth/decorators.js';
import type { AccountPrincipal } from '../auth/auth.types.js';

@Controller('agents')
export class AgentMemoryController {
  constructor(
    private readonly agentsService: AgentsService,
    private readonly agentMemoryService: AgentMemoryService,
  ) {}

  /** Long-term memory facts of an agent, read-only (spec 012). */
  @Get(':id/memory')
  async list(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
  ): Promise<MemoryFact[]> {
    // Throws 404 for unknown, malformed or other accounts' ids.
    await this.agentsService.findOne(account.id, id);
    return this.agentMemoryService.list(id);
  }
}
