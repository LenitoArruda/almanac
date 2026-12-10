import { Injectable, Logger } from '@nestjs/common';
import { Agent } from '@mastra/core/agent';
import type { AgentRecord } from './agent.types.js';
import { buildMastraTools } from '../tools/tools.registry.js';
import {
  AgentRunsRepository,
  type AgentRunSource,
} from './agent-runs.repository.js';

export type AgentInvocationInput = {
  source: 'webhook' | 'cron';
  payload?: unknown;
};

const MAX_STORED_ERROR = 500;

/** Keeps a short, human-readable error for the history without provider secrets. */
export function sanitizeRunError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw
    .replace(/sk-[A-Za-z0-9_*.-]+/g, 'sk-***')
    .replace(/Bearer\s+\S+/gi, 'Bearer ***')
    .slice(0, MAX_STORED_ERROR);
}

@Injectable()
export class AgentRuntimeService {
  private readonly logger = new Logger(AgentRuntimeService.name);

  constructor(private readonly runsRepository: AgentRunsRepository) {}

  private buildAgent(agent: AgentRecord): Agent {
    return new Agent({
      id: agent.id,
      name: agent.name,
      instructions: agent.instructions,
      model: agent.model,
      tools: buildMastraTools(agent.tools),
    });
  }

  /** Runs the model once and records the outcome in the run history. */
  private async execute(
    agent: AgentRecord,
    source: AgentRunSource,
    prompt: string,
  ): Promise<string> {
    const startedAt = Date.now();
    try {
      const result = await this.buildAgent(agent).generate(prompt, {
        modelSettings: { temperature: agent.temperature },
      });
      await this.record(agent, source, prompt, startedAt, {
        status: 'succeeded',
        output: result.text,
      });
      this.logger.log(
        `Agent ${agent.id} (${agent.name}) executed via ${source}`,
      );
      return result.text;
    } catch (error) {
      await this.record(agent, source, prompt, startedAt, {
        status: 'failed',
        error: sanitizeRunError(error),
      });
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Agent ${agent.id} (${agent.name}) execution failed via ${source}: ${message}`,
      );
      throw error;
    }
  }

  private async record(
    agent: AgentRecord,
    source: AgentRunSource,
    input: string,
    startedAt: number,
    outcome:
      | { status: 'succeeded'; output: string }
      | { status: 'failed'; error: string },
  ): Promise<void> {
    try {
      await this.runsRepository.create({
        agentId: agent.id,
        source,
        input,
        durationMs: Date.now() - startedAt,
        ...outcome,
      });
    } catch (error) {
      // History is best-effort: never let it break the run itself.
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Could not record run for agent ${agent.id}: ${message}`,
      );
    }
  }

  async invoke(agent: AgentRecord, input: AgentInvocationInput): Promise<void> {
    const prompt =
      input.source === 'webhook'
        ? `Webhook trigger payload:\n${JSON.stringify(input.payload ?? null)}`
        : (agent.trigger?.cron?.prompt ??
          'Cron trigger fired. Execute your instructions for this scheduled run.');

    await this.execute(agent, input.source, prompt);
  }

  /** Runs the agent once with a user prompt and waits for the model output. */
  async run(agent: AgentRecord, prompt: string): Promise<string> {
    return this.execute(agent, 'manual', prompt);
  }
}
