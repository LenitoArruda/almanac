import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module.js';
import { JevAgentRouter } from './agent-router.js';
import { ChatController } from './chat.controller.js';
import { ChatService } from './chat.service.js';
import { AGENT_ROUTER } from './chat.types.js';

@Module({
  imports: [AgentsModule],
  controllers: [ChatController],
  providers: [
    ChatService,
    JevAgentRouter,
    { provide: AGENT_ROUTER, useExisting: JevAgentRouter },
  ],
})
export class ChatModule {}
