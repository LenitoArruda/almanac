import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCache } from '../cache/cache.fakes.js';
import { readRagConfig } from '../rag/rag.config.js';
import { FakeEmbedder, FakeVectorStore } from '../rag/rag.fakes.js';
import { RagService } from '../rag/rag.service.js';
import type { AgentRecord } from './agent.types.js';
import { AgentMemoryService } from './agent-memory.service.js';
import { FakeMemoryStore } from './memory-store.fake.js';

const generate = vi.fn();
vi.mock('@mastra/core/agent', async () => {
  const { mockAgentClass } = await import('./agent-model.testing.js');
  return { Agent: mockAgentClass(() => generate) };
});

const { AgentRuntimeService } = await import('./agent-runtime.service.js');

const OWNER = '99999999-9999-4999-8999-999999999999';
const OTHER_OWNER = '88888888-8888-4888-8888-888888888888';

const base: AgentRecord = {
  id: '11111111-1111-4111-8111-111111111111',
  ownerId: OWNER,
  name: 'A',
  description: null,
  instructions: 'be brief',
  trigger: null,
  model: 'openai/gpt-4.1-mini',
  temperature: 0.4,
  status: 'active',
  tools: [],
  executionMode: 'single_shot',
  maxIterations: 5,
  requiresApproval: false,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('AgentRuntimeService cache (spec 014)', () => {
  let repository: {
    start: ReturnType<typeof vi.fn>;
    progress: ReturnType<typeof vi.fn>;
    finish: ReturnType<typeof vi.fn>;
  };
  let parts: ReturnType<typeof makeCache>;
  let service: InstanceType<typeof AgentRuntimeService>;

  const build = (
    cache: ReturnType<typeof makeCache>['cache'] | undefined,
    rag?: RagService,
  ) =>
    new AgentRuntimeService(
      repository as never,
      { findById: vi.fn() } as never,
      new AgentMemoryService(new FakeMemoryStore() as never) as never,
      rag,
      cache,
    );

  beforeEach(() => {
    generate.mockReset();
    repository = {
      start: vi.fn().mockResolvedValue('run-1'),
      progress: vi.fn().mockResolvedValue(undefined),
      finish: vi.fn().mockResolvedValue(undefined),
    };
    parts = makeCache();
    service = build(parts.cache);
  });

  const lastTransitions = () =>
    (
      repository.finish.mock.calls.at(-1)?.[1] as {
        transitions: { to: string; cache?: string }[];
      }
    ).transitions;

  it('answers a repeated single-shot input from the cache with the same result (CA1, CA14, CA18)', async () => {
    generate.mockResolvedValue({ text: 'Hello!' });
    const first = await service.run(base, 'hi');
    const second = await service.run(base, 'hi');
    expect(second).toBe(first);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(repository.finish.mock.calls.at(-1)?.[1]).toMatchObject({
      status: 'succeeded',
      output: 'Hello!',
    });
    expect(lastTransitions().find((t) => t.to === 'achieved')?.cache).toBe(
      'redis',
    );
  });

  it('does not reuse the cache across model, temperature, instructions or agent (CA2)', async () => {
    generate.mockResolvedValue({ text: 'x' });
    await service.run(base, 'hi');
    await service.run({ ...base, model: 'openai/other' }, 'hi');
    await service.run({ ...base, temperature: 0.9 }, 'hi');
    await service.run({ ...base, instructions: 'be long' }, 'hi');
    await service.run(
      { ...base, id: '22222222-2222-4222-8222-222222222222' },
      'hi',
    );
    expect(generate).toHaveBeenCalledTimes(5);
  });

  it('caches loop decisions only for identical context (CA3)', async () => {
    const loop = { ...base, executionMode: 'loop' as const };
    generate.mockResolvedValue({
      text: JSON.stringify({ action: 'final', answer: 'done' }),
    });
    await service.run(loop, 'goal');
    await service.run(loop, 'goal');
    await service.run(loop, 'another goal');
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('never caches an empty reply or a failure (CA11)', async () => {
    generate.mockResolvedValueOnce({ text: '' });
    await service.run(base, 'hi');
    generate.mockResolvedValueOnce({ text: 'real' });
    await service.run(base, 'hi');
    expect(generate).toHaveBeenCalledTimes(2);

    generate.mockRejectedValueOnce(new Error('provider down'));
    await expect(service.run(base, 'fails')).rejects.toThrow('provider down');
    generate.mockResolvedValueOnce({ text: 'ok' });
    await service.run(base, 'fails');
    expect(generate).toHaveBeenCalledTimes(4);
  });

  it('behaves as before when the cache is disabled or absent (CA13)', async () => {
    generate.mockResolvedValue({ text: 'x' });
    const off = build(makeCache({ enabled: false }).cache);
    await off.run(base, 'hi');
    await off.run(base, 'hi');
    const none = build(undefined);
    await none.run(base, 'hi');
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it('survives both cache layers being down (CA9)', async () => {
    parts.memory.down = true;
    parts.storage.failing = true;
    generate.mockResolvedValue({ text: 'still works' });
    await expect(service.run(base, 'hi')).resolves.toBe('still works');
  });

  it('marks a cached rag.search on the observation (CA4, CA14)', async () => {
    const store = new FakeVectorStore();
    const rag = new RagService(
      readRagConfig({}),
      store,
      new FakeEmbedder(),
      parts.cache,
    );
    await rag.ingestText(
      { account: OWNER, namespace: '' },
      'Notes',
      'The cat sat on the mat.',
    );
    const ragAgent = {
      ...base,
      executionMode: 'loop' as const,
      tools: ['rag.search'],
    };
    const svc = build(parts.cache, rag);
    let turn = 0;
    generate.mockImplementation(() => {
      turn += 1;
      return Promise.resolve({
        text:
          turn % 2 === 1
            ? JSON.stringify({
                action: 'tool',
                tool: 'rag.search',
                args: { query: 'cat' },
              })
            : JSON.stringify({ action: 'final', answer: 'a cat' }),
      });
    });
    await svc.run(ragAgent, 'find the cat', [], 'c1');
    expect(lastTransitions().some((t) => t.to === 'observing' && t.cache)).toBe(
      false,
    );
    generate.mockClear();
    turn = 0;
    // New objective, so the model is called again; the same search hits the cache.
    await svc.run(ragAgent, 'find the cat please', [], 'c2');
    const observing = lastTransitions().find((t) => t.to === 'observing');
    expect(observing?.cache).toBe('redis');
  });
  it('partitions the llm cache by the account of the agent (spec 016, CA7)', async () => {
    generate.mockResolvedValue({ text: 'x' });
    const spy = vi.spyOn(parts.cache, 'getOrCompute');

    await service.run(base, 'hi');
    expect(spy.mock.calls[0]?.[0]).toBe('llm');
    expect(spy.mock.calls[0]?.[1]).toBe(OWNER);

    // an identical agent of another account does not read the first one's entry
    const second = await service.run({ ...base, ownerId: OTHER_OWNER }, 'hi');
    expect(second).toBe('x');
    expect(generate).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls.at(-1)?.[1]).toBe(OTHER_OWNER);

    // while the same account is still served from its cache
    await service.run(base, 'hi');
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('shares one llm cache partition between agents that have no owner yet', async () => {
    generate.mockResolvedValue({ text: 'x' });
    const spy = vi.spyOn(parts.cache, 'getOrCompute');
    await service.run({ ...base, ownerId: null }, 'hi');
    expect(spy.mock.calls[0]?.[1]).toBe('legacy');
    await service.run({ ...base, ownerId: null }, 'hi');
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('does not serve a cached rag.search to an agent of another account (spec 016, CA7)', async () => {
    const store = new FakeVectorStore();
    const rag = new RagService(
      readRagConfig({}),
      store,
      new FakeEmbedder(),
      parts.cache,
    );
    const directory = {
      ragNamespaceOf: (accountId: string | null) =>
        Promise.resolve(accountId === OTHER_OWNER ? 'ns-other' : ''),
    };
    const svc = new AgentRuntimeService(
      repository as never,
      { findById: vi.fn() } as never,
      new AgentMemoryService(new FakeMemoryStore() as never) as never,
      rag,
      parts.cache,
      directory as never,
    );
    await rag.ingestText(
      { account: OWNER, namespace: '' },
      'Notes',
      'The cat sat on the mat.',
    );
    const search = {
      text: JSON.stringify({
        action: 'tool',
        tool: 'rag.search',
        args: { query: 'cat' },
      }),
    };
    const done = { text: JSON.stringify({ action: 'final', answer: 'ok' }) };
    const observation = () =>
      repository.finish.mock.calls
        .at(-1)?.[1]
        .transitions.find((t: { to: string }) => t.to === 'observing') as {
        cache?: string;
        observation?: unknown;
      };
    const ragAgent = {
      ...base,
      executionMode: 'loop' as const,
      tools: ['rag.search'],
    };

    generate.mockResolvedValueOnce(search).mockResolvedValueOnce(done);
    await svc.run(ragAgent, 'one');
    expect(JSON.stringify(observation())).toContain('The cat sat');
    generate.mockResolvedValueOnce(search).mockResolvedValueOnce(done);
    await svc.run({ ...ragAgent, ownerId: OTHER_OWNER }, 'two');

    // the other account searched its own (empty) namespace: not a cache hit
    expect(observation().cache).toBeUndefined();
    expect(JSON.stringify(observation())).not.toContain('The cat sat');
  });
});
