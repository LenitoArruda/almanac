import {
  BadRequestException,
  HttpException,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { z } from 'zod';
import { AgentsService } from '../agents/agents.service.js';
import { checkRunInput } from '../agents/guardrails.js';
import {
  AGENT_ROUTER,
  RouterUnavailableError,
  type AgentRouter,
  type ChatErrorCode,
  type ChatEvent,
} from './chat.types.js';

/** Optional agent picked by the user with a slash command (spec 041). */
const chosenAgentSchema = z.uuid();

/** Size of one streamed piece of text, in characters (cut at a word boundary when possible). */
const CHUNK_CHARS = 48;

export function splitIntoChunks(text: string): string[] {
  const chunks: string[] = [];
  let rest = text;
  while (rest.length > 0) {
    if (rest.length <= CHUNK_CHARS) {
      chunks.push(rest);
      break;
    }
    const space = rest.lastIndexOf(' ', CHUNK_CHARS - 1);
    const cut = space > 0 ? space + 1 : CHUNK_CHARS;
    chunks.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return chunks;
}

function messageOf(error: HttpException, fallback: string): string {
  const body = error.getResponse();
  if (typeof body === 'object' && body !== null && 'message' in body) {
    const message = (body as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return fallback;
}

/**
 * The chat (spec 040): the router picks one active agent of the account, the
 * run goes through `AgentsService.run` (so approval, guardrails, limits and
 * isolation are the ones of every other run) and the verified answer is
 * streamed. The conversation is kept by the client; nothing is stored here
 * besides the run itself.
 */
@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  constructor(
    private readonly agents: AgentsService,
    @Inject(AGENT_ROUTER) private readonly router: AgentRouter,
  ) {}

  /**
   * Throws `400` for a malformed or oversized payload, before anything is sent
   * anywhere. `agentId` (spec 041) is the agent the user picked with a slash
   * command; the rest is the usual run payload.
   */
  validate(payload: unknown) {
    let rest = payload;
    let agentId: string | undefined;
    if (typeof payload === 'object' && payload !== null) {
      const { agentId: raw, ...others } = payload as Record<string, unknown>;
      rest = others;
      if (raw !== undefined) {
        const parsed = chosenAgentSchema.safeParse(raw);
        if (!parsed.success) {
          throw new BadRequestException({ message: 'Invalid run payload' });
        }
        agentId = parsed.data;
      }
    }
    return { ...this.agents.parseRunPayload(rest), agentId };
  }

  async *stream(
    accountId: string,
    payload: ReturnType<ChatService['validate']>,
    isClosed: () => boolean,
  ): AsyncGenerator<ChatEvent> {
    const error = (code: ChatErrorCode, message: string): ChatEvent => ({
      type: 'error',
      code,
      message,
    });
    const history = payload.history ?? [];

    // The prompt reaches the JEV (an outside service) only after the input
    // guardrails accept it (spec 018): a credential or an attack never leaves.
    const refused = checkRunInput(payload.input, history);
    if (refused) {
      this.agents.recordChatInputBlocked(accountId, refused);
      yield error(
        'blocked',
        'Your request was blocked by the platform guardrails.',
      );
      return;
    }

    const candidates = await this.agents.findRoutable(accountId);
    if (candidates.length === 0) {
      yield { type: 'none', reason: 'no_agents' };
      yield { type: 'done' };
      return;
    }

    // A slash command (spec 041) fixes the agent: the router is not called and
    // nothing leaves for the outside service. Only active agents of the
    // account count, so another account's or an inactive agent looks the same
    // as one that does not exist.
    let picked: { id: string; name: string } | undefined;
    if (payload.agentId) {
      picked = candidates.find((candidate) => candidate.id === payload.agentId);
      if (!picked) {
        yield { type: 'none', reason: 'agent_unavailable' };
        yield { type: 'done' };
        return;
      }
    } else {
      yield { type: 'routing' };
      let pickedId: string | null;
      try {
        const lease = this.agents.admitRouting(accountId);
        try {
          pickedId = await this.router.choose({
            prompt: payload.input,
            history,
            agents: candidates,
          });
        } finally {
          lease.release();
        }
      } catch (caught) {
        if (caught instanceof HttpException && caught.getStatus() === 429) {
          yield error(
            'rate_limited',
            'Too many requests. Try again in a moment.',
          );
        } else {
          if (!(caught instanceof RouterUnavailableError)) {
            this.logger.warn('Unexpected routing failure');
          }
          yield error(
            'router_unavailable',
            'The assistant could not choose an agent right now. Try again.',
          );
        }
        return;
      }
      picked = candidates.find((candidate) => candidate.id === pickedId);
      if (!picked) {
        yield { type: 'none', reason: 'no_match' };
        yield { type: 'done' };
        return;
      }
    }
    yield {
      type: 'agent',
      agentId: picked.id,
      name: picked.name,
      chosenBy: payload.agentId ? 'user' : 'router',
    };

    try {
      const result = await this.agents.run(
        accountId,
        picked.id,
        {
          input: payload.input,
          history,
          ...(payload.conversationId
            ? { conversationId: payload.conversationId }
            : {}),
        },
        'chat',
      );
      if ('status' in result) {
        yield {
          type: 'approval',
          agentId: picked.id,
          runId: result.runId,
          plan: result.plan,
        };
        yield { type: 'done' };
        return;
      }
      // The text was verified by the output guardrails before it got here (spec 018).
      for (const text of splitIntoChunks(result.output)) {
        if (isClosed()) return;
        yield { type: 'chunk', text };
      }
      yield { type: 'done' };
    } catch (caught) {
      if (caught instanceof HttpException) {
        const status = caught.getStatus();
        if (status === 422) {
          yield error('blocked', messageOf(caught, 'The request was blocked.'));
          return;
        }
        if (status === 429) {
          yield error(
            'rate_limited',
            'Too many requests. Try again in a moment.',
          );
          return;
        }
        if (status === 409 || status === 404) {
          yield { type: 'none', reason: 'no_match' };
          yield { type: 'done' };
          return;
        }
      }
      yield error('run_failed', 'The agent run failed. Try again.');
    }
  }
}
