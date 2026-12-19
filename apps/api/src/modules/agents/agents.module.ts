import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { RagModule } from '../rag/rag.module.js';
import { ToolsController } from '../tools/tools.controller.js';
import { AgentMemoryController } from './agent-memory.controller.js';
import { AgentMemoryRepository } from './agent-memory.repository.js';
import { AgentMemoryService } from './agent-memory.service.js';
import { AgentsController } from './agents.controller.js';
import { AgentWebhooksController } from './agent-webhooks.controller.js';
import { AgentRunsController } from './agent-runs.controller.js';
import { AgentRunsRepository } from './agent-runs.repository.js';
import { AgentsRepository } from './agents.repository.js';
import { AgentsService } from './agents.service.js';
import { AgentRuntimeService } from './agent-runtime.service.js';
import { AgentTriggerService } from './agent-trigger.service.js';
import { RunAdmission } from './run-admission.js';
import { OutputRuleVerifier } from './output-rule-verifier.js';
import { TelemetryBusModule } from '../telemetry/telemetry-bus.module.js';

@Module({
  imports: [ScheduleModule.forRoot(), RagModule, TelemetryBusModule],
  controllers: [
    AgentsController,
    AgentRunsController,
    AgentMemoryController,
    AgentWebhooksController,
    ToolsController,
  ],
  providers: [
    AgentsRepository,
    AgentRunsRepository,
    AgentMemoryRepository,
    AgentMemoryService,
    RunAdmission,
    OutputRuleVerifier,
    AgentsService,
    AgentRuntimeService,
    AgentTriggerService,
  ],
  exports: [AgentsService, AgentsRepository, AgentRunsRepository, RunAdmission],
})
export class AgentsModule {}
