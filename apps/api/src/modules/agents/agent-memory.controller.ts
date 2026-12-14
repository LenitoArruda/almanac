import { Controller, Get, Param } from '@nestjs/common';
import type { MemoryFact } from './agent-memory.repository.js';
import { AgentMemoryService } from './agent-memory.service.js';
import { AgentsService } from './agents.service.js';

@Controller('agents')
export class AgentMemoryController {
  constructor(
    private readonly agentsService: AgentsService,
    private readonly agentMemoryService: AgentMemoryService,
  ) {}

  /** Long-term memory facts of an agent, read-only (spec 012). */
  @Get(':id/memory')
  async list(@Param('id') id: string): Promise<MemoryFact[]> {
    // Throws 404 for unknown or malformed ids.
    await this.agentsService.findOne(id);
    return this.agentMemoryService.list(id);
  }
}
