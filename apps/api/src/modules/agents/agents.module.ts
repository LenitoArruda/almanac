import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { ToolsController } from '../tools/tools.controller.js';
import { AgentsController } from './agents.controller.js';
import { AgentWebhooksController } from './agent-webhooks.controller.js';
import { AgentRunsController } from './agent-runs.controller.js';
import { AgentRunsRepository } from './agent-runs.repository.js';
import { AgentsRepository } from './agents.repository.js';
import { AgentsService } from './agents.service.js';
import { AgentRuntimeService } from './agent-runtime.service.js';
import { AgentTriggerService } from './agent-trigger.service.js';

@Module({
  imports: [ScheduleModule.forRoot()],
  controllers: [
    AgentsController,
    AgentRunsController,
    AgentWebhooksController,
    ToolsController,
  ],
  providers: [
    AgentsRepository,
    AgentRunsRepository,
    AgentsService,
    AgentRuntimeService,
    AgentTriggerService,
  ],
})
export class AgentsModule {}
