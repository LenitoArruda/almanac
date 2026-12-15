import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import {
  AgentRunsRepository,
  type AgentRunResponse,
} from './agent-runs.repository.js';
import { AgentsService } from './agents.service.js';
import { CurrentAccount } from '../auth/decorators.js';
import type { AccountPrincipal } from '../auth/auth.types.js';

@Controller('agents')
export class AgentRunsController {
  constructor(
    private readonly agentsService: AgentsService,
    private readonly agentRunsRepository: AgentRunsRepository,
  ) {}

  @Post(':id/runs/:runId/approve')
  @HttpCode(200)
  async approve(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
    @Param('runId') runId: string,
  ): Promise<{ output: string }> {
    return this.agentsService.approveRun(account.id, id, runId);
  }

  @Post(':id/runs/:runId/reject')
  @HttpCode(200)
  async reject(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
    @Param('runId') runId: string,
    @Body() body: unknown,
  ): Promise<{ status: 'rejected' }> {
    return this.agentsService.rejectRun(account.id, id, runId, body);
  }

  @Get(':id/runs')
  async list(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
  ): Promise<AgentRunResponse[]> {
    // Throws 404 for unknown, malformed or other accounts' ids.
    await this.agentsService.findOne(account.id, id);
    return this.agentRunsRepository.findByAgent(id);
  }
}
