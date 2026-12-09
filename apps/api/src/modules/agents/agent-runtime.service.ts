import { Injectable, Logger } from '@nestjs/common';
import { Agent } from '@mastra/core/agent';
import type { AgentRecord } from './agent.types.js';

export type AgentInvocationInput = {
  source: 'webhook' | 'cron';
  payload?: unknown;
};

@Injectable()
export class AgentRuntimeService {
  private readonly logger = new Logger(AgentRuntimeService.name);

  async invoke(agent: AgentRecord, input: AgentInvocationInput): Promise<void> {
    const model = process.env.MASTRA_MODEL ?? 'openai/gpt-4o-mini';

    const mastraAgent = new Agent({
      id: agent.id,
      name: agent.name,
      instructions: agent.instructions,
      model,
    });

    const prompt =
      input.source === 'webhook'
        ? `Webhook trigger payload:\n${JSON.stringify(input.payload ?? null)}`
        : 'Cron trigger fired. Execute your instructions for this scheduled run.';

    try {
      await mastraAgent.generate(prompt);
      this.logger.log(
        `Agent ${agent.id} (${agent.name}) executed via ${input.source}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(
        `Agent ${agent.id} (${agent.name}) execution failed via ${input.source}: ${message}`,
      );
      throw error;
    }
  }
}
