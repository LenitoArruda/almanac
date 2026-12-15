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
import { Public, SkipOriginCheck } from '../auth/decorators.js';

@Controller('webhooks/agents')
export class AgentWebhooksController {
  constructor(
    private readonly agentsService: AgentsService,
    private readonly agentRuntimeService: AgentRuntimeService,
  ) {}

  // The one route that needs no session: external systems call it with the secret
  // token in the URL (spec 016, CA7). The run belongs to the agent's account.
  @Public()
  @SkipOriginCheck()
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
