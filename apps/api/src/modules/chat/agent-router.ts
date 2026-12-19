import { Injectable, Logger } from '@nestjs/common';
import { TypeSafeClient, choice } from '@typesafe-ai/sdk';
import { maskSecrets } from '../agents/secrets.js';
import {
  RouterUnavailableError,
  type AgentRouter,
  type RouterRequest,
} from './chat.types.js';

/** The JEV answer that means "no agent fits". */
const NONE_LABEL = 'none';
const ROUTER_TIMEOUT_MS = 5000;
const MAX_HISTORY_TURNS = 8;
const MAX_TURN_CHARS = 500;
const MAX_DESCRIPTION_CHARS = 300;

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * Picks the agent with the JEV decision model of TypeSafe AI (spec 040): one
 * `choice` question whose labels are positions (`a1`, `a2`...), never agent ids,
 * and whose descriptions are the agent name and its short description. The
 * instructions of an agent never leave the server. The key lives in
 * `TYPESAFE_API_KEY` and is read on each call.
 */
@Injectable()
export class JevAgentRouter implements AgentRouter {
  private readonly logger = new Logger(JevAgentRouter.name);

  async choose({
    prompt,
    history,
    agents,
  }: RouterRequest): Promise<string | null> {
    const apiKey = process.env.TYPESAFE_API_KEY?.trim();
    if (!apiKey) {
      this.logger.warn('TYPESAFE_API_KEY is not set');
      throw new RouterUnavailableError();
    }

    const labels = new Map(agents.map((agent, i) => [`a${i + 1}`, agent.id]));
    const criteria: Record<string, string> = {
      [NONE_LABEL]: 'No agent fits the request.',
    };
    agents.forEach((agent, i) => {
      criteria[`a${i + 1}`] = maskSecrets(
        `${agent.name}: ${clip(agent.description, MAX_DESCRIPTION_CHARS)}`,
      );
    });

    try {
      const client = new TypeSafeClient({ apiKey, timeout: ROUTER_TIMEOUT_MS });
      const response = await client.systemOne(
        {
          state: {
            conversation: history.slice(-MAX_HISTORY_TURNS).map((turn) => ({
              role: turn.role,
              content: clip(turn.content, MAX_TURN_CHARS),
            })),
            latest_request: prompt,
          },
          questions: {
            agent: choice(
              'Which agent should handle the latest request of the user? Answer none if no agent fits.',
              criteria,
            ),
          },
        },
        { timeout: ROUTER_TIMEOUT_MS, retry: { maxRetries: 0 } },
      );
      const picked = response.answers.agent.choice;
      // Anything outside the offered labels is treated as "no agent fits".
      return labels.get(picked) ?? null;
    } catch (error) {
      // Details (status, key hints) stay out of the log and of the client.
      this.logger.warn(
        `JEV routing failed: ${error instanceof Error ? error.name : 'unknown error'}`,
      );
      throw new RouterUnavailableError(error);
    }
  }
}
