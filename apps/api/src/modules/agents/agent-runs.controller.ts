import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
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

  @Post(':id/runs/:runId/approve')
  @HttpCode(200)
  async approve(
    @Param('id') id: string,
    @Param('runId') runId: string,
  ): Promise<{ output: string }> {
    return this.agentsService.approveRun(id, runId);
  }

  @Post(':id/runs/:runId/reject')
  @HttpCode(200)
  async reject(
    @Param('id') id: string,
    @Param('runId') runId: string,
    @Body() body: unknown,
  ): Promise<{ status: 'rejected' }> {
    return this.agentsService.rejectRun(id, runId, body);
  }

  @Get(':id/runs')
  async list(@Param('id') id: string): Promise<AgentRunResponse[]> {
    // Throws 404 for unknown or malformed ids.
    await this.agentsService.findOne(id);
    return this.agentRunsRepository.findByAgent(id);
  }
}
