import {
  Body,
  Controller,
  HttpCode,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { AgentRuntimeService } from './agent-runtime.service.js';
import { AgentsService } from './agents.service.js';

@Controller('webhooks/agents')
export class AgentWebhooksController {
  constructor(
    private readonly agentsService: AgentsService,
    private readonly agentRuntimeService: AgentRuntimeService,
  ) {}

  @Post(':token')
  @HttpCode(202)
  async trigger(
    @Param('token') token: string,
    @Body() body: unknown,
  ): Promise<{ accepted: true; agentId: string }> {
    const agent = await this.agentsService.findByWebhookToken(token);
    if (!agent || !agent.trigger?.webhook?.enabled) {
      throw new NotFoundException('Webhook not found');
    }

    void this.agentRuntimeService
      .invoke(agent, { source: 'webhook', payload: body })
      .catch(() => {
        // Error is logged inside AgentRuntimeService.
      });

    return { accepted: true, agentId: agent.id };
  }
}
