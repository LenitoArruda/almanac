import { Agent } from '@mastra/core/agent';
import type { ModelReply, PersonalAiModel } from './personal-ai.types.js';

/** Mastra as a plain model client, like the platform runtime uses it (spec 009). */
export class MastraPersonalAiModel implements PersonalAiModel {
  constructor(private readonly model: string) {}

  async complete(
    request: Parameters<PersonalAiModel['complete']>[0],
  ): Promise<ModelReply> {
    const agent = new Agent({
      id: 'personal-ai',
      name: 'Personal AI',
      instructions: request.system,
      model: this.model as `${string}/${string}`,
    });
    const result = await agent.generate(
      request.messages.map((message) =>
        message.role === 'user'
          ? { role: 'user' as const, content: message.content }
          : { role: 'assistant' as const, content: message.content },
      ),
      {
        modelSettings: {
          temperature: 0.3,
          maxOutputTokens: request.maxOutputTokens,
        },
        ...(request.signal ? { abortSignal: request.signal } : {}),
      },
    );
    return { text: result.text, usage: result.totalUsage ?? result.usage };
  }
}
