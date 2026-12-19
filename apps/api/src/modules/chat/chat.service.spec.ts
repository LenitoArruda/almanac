import { describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { ChatService, splitIntoChunks } from './chat.service.js';
import type { AgentRouter, ChatEvent } from './chat.types.js';

describe('splitIntoChunks', () => {
  it('keeps short text whole and never loses a character', () => {
    expect(splitIntoChunks('hello')).toEqual(['hello']);
    const long = 'The quick brown fox jumps over the lazy dog. '.repeat(10);
    const chunks = splitIntoChunks(long);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(long);
    expect(chunks.every((chunk) => chunk.length <= 48)).toBe(true);
  });

  it('cuts a long word without spaces and keeps newlines', () => {
    const word = 'x'.repeat(130);
    expect(splitIntoChunks(word).join('')).toBe(word);
    expect(splitIntoChunks('a\n\nb').join('')).toBe('a\n\nb');
    expect(splitIntoChunks('')).toEqual([]);
  });
});

const AGENT_A = '11111111-1111-4111-8111-111111111111';
const AGENT_B = '22222222-2222-4222-8222-222222222222';

function build(choose: AgentRouter['choose']) {
  const run = vi.fn(async () => ({ output: 'answer' }));
  const agents = {
    parseRunPayload: (payload: unknown) => payload as { input: string },
    findRoutable: async () => [
      { id: AGENT_A, name: 'Reviewer', description: 'reviews' },
    ],
    admitRouting: () => ({ release: () => undefined }),
    recordChatInputBlocked: () => undefined,
    run,
  };
  const router = { choose: vi.fn(choose) };
  const service = new ChatService(agents as never, router);
  return { service, run, router };
}

async function collect(
  service: ChatService,
  body: Record<string, unknown>,
): Promise<ChatEvent[]> {
  const events: ChatEvent[] = [];
  for await (const event of service.stream(
    'acc',
    service.validate(body),
    () => false,
  )) {
    events.push(event);
  }
  return events;
}

describe('ChatService with a slash command (spec 041)', () => {
  it('rejects an agentId that is not a uuid', () => {
    const { service } = build(async () => null);
    expect(() => service.validate({ input: 'hi', agentId: 'nope' })).toThrow(
      BadRequestException,
    );
  });

  it('runs the chosen agent without calling the router', async () => {
    const { service, run, router } = build(async () => AGENT_B);
    const events = await collect(service, { input: 'hi', agentId: AGENT_A });
    expect(router.choose).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledWith(
      'acc',
      AGENT_A,
      expect.objectContaining({ input: 'hi' }),
      'chat',
    );
    expect(events[0]).toEqual({
      type: 'agent',
      agentId: AGENT_A,
      name: 'Reviewer',
      chosenBy: 'user',
    });
    expect(events.some((event) => event.type === 'chunk')).toBe(true);
  });

  it('treats an inactive, removed or foreign agent as unavailable and runs nothing', async () => {
    const { service, run, router } = build(async () => AGENT_A);
    const events = await collect(service, { input: 'hi', agentId: AGENT_B });
    expect(events).toEqual([
      { type: 'none', reason: 'agent_unavailable' },
      { type: 'done' },
    ]);
    expect(run).not.toHaveBeenCalled();
    expect(router.choose).not.toHaveBeenCalled();
  });

  it('keeps routing through the router when there is no agentId', async () => {
    const { service, router } = build(async () => AGENT_A);
    const events = await collect(service, { input: 'hi' });
    expect(router.choose).toHaveBeenCalledTimes(1);
    expect(events[1]).toMatchObject({ type: 'agent', chosenBy: 'router' });
  });
});
