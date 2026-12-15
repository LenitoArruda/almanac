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
import { CurrentAccount } from '../auth/decorators.js';
import type { AccountPrincipal } from '../auth/auth.types.js';
import type { AgentResponse } from './agent.types.js';
import { AgentsService, type RunResult } from './agents.service.js';

@Controller('agents')
export class AgentsController {
  constructor(private readonly agentsService: AgentsService) {}

  @Post()
  async create(
    @CurrentAccount() account: AccountPrincipal,
    @Body() body: unknown,
  ): Promise<AgentResponse> {
    return this.agentsService.create(account.id, body);
  }

  @Get()
  async findAll(
    @CurrentAccount() account: AccountPrincipal,
  ): Promise<AgentResponse[]> {
    return this.agentsService.findAll(account.id);
  }

  @Get(':id')
  async findOne(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
  ): Promise<AgentResponse> {
    return this.agentsService.findOne(account.id, id);
  }

  @Patch(':id')
  async update(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
    @Body() body: unknown,
  ): Promise<AgentResponse> {
    return this.agentsService.update(account.id, id, body);
  }

  @Post(':id/run')
  @HttpCode(200)
  async run(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RunResult> {
    const result = await this.agentsService.run(account.id, id, body);
    // A run waiting for approval is accepted, not finished (spec 015).
    if ('status' in result) res.status(202);
    return result;
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(
    @CurrentAccount() account: AccountPrincipal,
    @Param('id') id: string,
  ): Promise<void> {
    await this.agentsService.remove(account.id, id);
  }
}
