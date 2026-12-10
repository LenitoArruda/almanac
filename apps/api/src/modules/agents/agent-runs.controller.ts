import { Controller, Get, Param } from '@nestjs/common';
import {
  AgentRunsRepository,
  type AgentRunResponse,
} from './agent-runs.repository.js';
import { AgentsService } from './agents.service.js';

@Controller('agents')
export class AgentRunsController {
  constructor(
    private readonly agentsService: AgentsService,
    private readonly agentRunsRepository: AgentRunsRepository,
  ) {}

  @Get(':id/runs')
  async list(@Param('id') id: string): Promise<AgentRunResponse[]> {
    // Throws 404 for unknown or malformed ids.
    await this.agentsService.findOne(id);
    return this.agentRunsRepository.findByAgent(id);
  }
}
