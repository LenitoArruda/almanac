import { Module } from '@nestjs/common';
import { Pool } from 'pg';
import { AgentsModule } from '../agents/agents.module.js';
import { PG_POOL } from '../database/database.constants.js';
import { RagModule } from '../rag/rag.module.js';
import { AuditService } from './audit.service.js';
import { KnowledgeService } from './knowledge.service.js';
import { MastraPersonalAiModel } from './mastra-model.js';
import { MemoryService } from './memory.service.js';
import { PersonalAiAgent } from './personal-ai.agent.js';
import {
  PERSONAL_AI_CONFIG,
  readPersonalAiConfig,
  type PersonalAiConfig,
} from './personal-ai.config.js';
import { PersonalAiController } from './personal-ai.controller.js';
import { PersonalAiGuard } from './personal-ai.guard.js';
import { PersonalAiService } from './personal-ai.service.js';
import { PgPersonalAiStore } from './personal-ai.store.js';
import { PersonalAiTools, WEB_TOOLS } from './personal-ai.tools.js';
import { PERSONAL_AI_MODEL, PERSONAL_AI_STORE } from './personal-ai.types.js';
import { OpenAiVoiceService, VOICE_SERVICE } from './voice.service.js';
import { WebTools } from './web-tools.js';
import { PgWorkspaceDb, WORKSPACE_DB } from './workspace-db.js';

@Module({
  imports: [RagModule, AgentsModule],
  controllers: [PersonalAiController],
  providers: [
    { provide: PERSONAL_AI_CONFIG, useFactory: () => readPersonalAiConfig() },
    { provide: PERSONAL_AI_STORE, useClass: PgPersonalAiStore },
    {
      provide: PERSONAL_AI_MODEL,
      useFactory: (config: PersonalAiConfig) =>
        new MastraPersonalAiModel(config.model),
      inject: [PERSONAL_AI_CONFIG],
    },
    {
      provide: WORKSPACE_DB,
      useFactory: (admin: Pool, config: PersonalAiConfig) =>
        new PgWorkspaceDb(
          admin,
          config.agentDatabaseUrl
            ? new Pool({ connectionString: config.agentDatabaseUrl, max: 3 })
            : null,
          config,
        ),
      inject: [PG_POOL, PERSONAL_AI_CONFIG],
    },
    {
      provide: WEB_TOOLS,
      useFactory: (config: PersonalAiConfig) =>
        new WebTools({
          maxBytes: config.webMaxBytes,
          timeoutMs: config.webTimeoutMs,
        }),
      inject: [PERSONAL_AI_CONFIG],
    },
    {
      provide: VOICE_SERVICE,
      useFactory: (config: PersonalAiConfig) =>
        new OpenAiVoiceService({
          transcription: config.transcriptionModel,
          speech: config.speechModel,
          voice: config.voice,
        }),
      inject: [PERSONAL_AI_CONFIG],
    },
    AuditService,
    MemoryService,
    KnowledgeService,
    PersonalAiTools,
    PersonalAiAgent,
    PersonalAiService,
    PersonalAiGuard,
  ],
})
export class PersonalAiModule {}
