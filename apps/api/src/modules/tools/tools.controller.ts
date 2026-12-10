import { Controller, Get } from '@nestjs/common';
import { listTools, type ToolSummary } from './tools.registry.js';

@Controller('tools')
export class ToolsController {
  @Get()
  list(): ToolSummary[] {
    return listTools();
  }
}
