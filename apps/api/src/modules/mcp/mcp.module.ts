import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module.js';
import { McpController } from './mcp.controller.js';
import { McpService } from './mcp.service.js';

@Module({
  imports: [AgentsModule],
  controllers: [McpController],
  providers: [McpService],
})
export class McpModule {}
