import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import type { AgentResponse } from './agent.types.js';
import { AgentsService, type RunResult } from './agents.service.js';

@Controller('agents')
export class AgentsController {
  constructor(private readonly agentsService: AgentsService) {}

  @Post()
  async create(@Body() body: unknown): Promise<AgentResponse> {
    return this.agentsService.create(body);
  }

  @Get()
  async findAll(): Promise<AgentResponse[]> {
    return this.agentsService.findAll();
  }

  @Get(':id')
  async findOne(@Param('id') id: string): Promise<AgentResponse> {
    return this.agentsService.findOne(id);
  }

  @Patch(':id')
  async update(
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AgentResponse> {
    return this.agentsService.update(id, body);
  }

  @Post(':id/run')
  @HttpCode(200)
  async run(
    @Param('id') id: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RunResult> {
    const result = await this.agentsService.run(id, body);
    // A run waiting for approval is accepted, not finished (spec 015).
    if ('status' in result) res.status(202);
    return result;
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id') id: string): Promise<void> {
    await this.agentsService.remove(id);
  }
}
