import {
  Body,
  Controller,
  HttpCode,
  NotFoundException,
  Param,
  PayloadTooLargeException,
  Post,
} from '@nestjs/common';
import { AgentRuntimeService } from './agent-runtime.service.js';
import { AgentsService } from './agents.service.js';
import { Public, SkipOriginCheck } from '../auth/decorators.js';
import { SecurityLog } from '../auth/security-log.js';
import {
  RunAdmission,
  RunLimitError,
  accountKeyOf,
  tooManyRuns,
  type RunLease,
} from './run-admission.js';

@Controller('webhooks/agents')
export class AgentWebhooksController {
  constructor(
    private readonly agentsService: AgentsService,
    private readonly agentRuntimeService: AgentRuntimeService,
    private readonly runAdmission: RunAdmission = new RunAdmission(),
    private readonly securityLog?: SecurityLog,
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

    // The payload goes into the prompt: it obeys the input size limit (spec 017, CA1).
    if (
      JSON.stringify(body ?? null).length >
      this.runAdmission.limits.maxInputChars
    ) {
      throw new PayloadTooLargeException('Webhook payload is too large');
    }

    // The caller must know when a limit refuses the call, so admission is checked
    // here, before accepting, and the run slot is held until the run settles (CA5).
    let lease: RunLease;
    try {
      this.runAdmission.checkWebhook(agent.id);
      lease = this.runAdmission.acquire(accountKeyOf(agent));
    } catch (error) {
      if (!(error instanceof RunLimitError)) throw error;
      this.securityLog?.event('run_limit_exceeded', {
        ...(agent.ownerId ? { accountId: agent.ownerId } : {}),
        reason: `${error.limit}:webhook`,
      });
      throw tooManyRuns();
    }

    void this.agentRuntimeService
      .invoke(agent, { source: 'webhook', payload: body }, lease)
      .catch(() => {
        // Error is logged inside AgentRuntimeService.
      })
      .finally(() => lease.release());

    return { accepted: true, agentId: agent.id };
  }
}
