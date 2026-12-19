import { Module } from '@nestjs/common';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { DatabaseModule } from './modules/database/database.module.js';
import { CacheModule } from './modules/cache/cache.module.js';
import { AgentsModule } from './modules/agents/agents.module.js';
import { RagModule } from './modules/rag/rag.module.js';
import { McpModule } from './modules/mcp/mcp.module.js';
import { ChatModule } from './modules/chat/chat.module.js';
import { PersonalAiModule } from './modules/personal-ai/personal-ai.module.js';
import { TelemetryModule } from './modules/telemetry/telemetry.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'api',
    }),
    DatabaseModule,
    AuthModule,
    CacheModule,
    AgentsModule,
    RagModule,
    McpModule,
    ChatModule,
    PersonalAiModule,
    TelemetryModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
