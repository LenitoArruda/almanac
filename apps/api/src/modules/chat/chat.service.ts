import { HttpException, Inject, Injectable, Logger } from '@nestjs/common';
import { AgentsService } from '../agents/agents.service.js';
import { checkRunInput } from '../agents/guardrails.js';
import {
  AGENT_ROUTER,
  RouterUnavailableError,
  type AgentRouter,
  type ChatErrorCode,
  type ChatEvent,
} from './chat.types.js';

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

  /** Throws `400` for a malformed or oversized payload, before anything is sent anywhere. */
  validate(payload: unknown) {
    return this.agents.parseRunPayload(payload);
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

    const picked = candidates.find((candidate) => candidate.id === pickedId);
    if (!picked) {
      yield { type: 'none', reason: 'no_match' };
      yield { type: 'done' };
      return;
    }
    yield { type: 'agent', agentId: picked.id, name: picked.name };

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
