import { Module } from '@nestjs/common';
import { AgentsModule } from '../agents/agents.module.js';
import { McpController } from './mcp.controller.js';
import { MCP_CONFIG, readMcpConfig } from './mcp.config.js';
import { McpService } from './mcp.service.js';

@Module({
  imports: [AgentsModule],
  controllers: [McpController],
  providers: [
    { provide: MCP_CONFIG, useFactory: () => readMcpConfig() },
    McpService,
  ],
})
export class McpModule {}
