import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { SchedulerRegistry } from '@nestjs/schedule';
import { CronJob } from 'cron';
import { validateCronExpression } from 'cron';
import { AgentRuntimeService } from './agent-runtime.service.js';
import { AgentsRepository } from './agents.repository.js';
import type { AgentRecord } from './agent.types.js';

function cronJobName(agentId: string): string {
  return `agent-cron-${agentId}`;
}

@Injectable()
export class AgentTriggerService implements OnModuleInit {
  private readonly logger = new Logger(AgentTriggerService.name);

  constructor(
    private readonly schedulerRegistry: SchedulerRegistry,
    private readonly agentsRepository: AgentsRepository,
    private readonly agentRuntimeService: AgentRuntimeService,
  ) {}

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === 'test' || process.env.VITEST) {
      return;
    }

    try {
      const agents = await this.agentsRepository.findAll();
      for (const agent of agents) {
        this.syncAgentTriggers(agent);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Could not load agent triggers on startup: ${message}`);
    }
  }

  validateCronExpressionOrThrow(expression: string): void {
    const validation = validateCronExpression(expression);
    if (!validation.valid) {
      throw new Error('Invalid cron expression');
    }
  }

  syncAgentTriggers(agent: AgentRecord): void {
    this.unregisterCron(agent.id);

    const cron = agent.trigger?.cron;
    if (cron?.enabled && cron.expression) {
      this.registerCron(agent);
    }
  }

  removeAgentTriggers(agentId: string): void {
    this.unregisterCron(agentId);
  }

  private registerCron(agent: AgentRecord): void {
    const cron = agent.trigger?.cron;
    if (!cron?.enabled || !cron.expression) {
      return;
    }

    const name = cronJobName(agent.id);
    const job = new CronJob(
      cron.expression,
      () => {
        void (async () => {
          const current = await this.agentsRepository.findById(agent.id);
          if (!current || !current.trigger?.cron?.enabled) {
            return;
          }

          await this.agentRuntimeService.invoke(current, { source: 'cron' });
        })().catch((error: unknown) => {
          const message =
            error instanceof Error ? error.message : String(error);
          this.logger.error(
            `Cron trigger failed for agent ${agent.id}: ${message}`,
          );
        });
      },
      null,
      false,
      'UTC',
    );

    this.schedulerRegistry.addCronJob(name, job);
    job.start();
    this.logger.log(`Registered cron trigger for agent ${agent.id}`);
  }

  private unregisterCron(agentId: string): void {
    const name = cronJobName(agentId);
    if (!this.schedulerRegistry.doesExist('cron', name)) {
      return;
    }

    this.schedulerRegistry.deleteCronJob(name);
    this.logger.log(`Unregistered cron trigger for agent ${agentId}`);
  }
}
