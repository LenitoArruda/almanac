import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootFlow, say, type Flow, type RunView } from './flow-helpers.js';

// Spec 019, CA1: the response cache. The same question to the same agent is
// answered without calling the model again; any change that matters misses.
const generate = vi.fn();
vi.mock('@mastra/core/agent', async () => {
  const { mockAgentClass } =
    await import('../src/modules/agents/agent-model.testing.js');
  return { Agent: mockAgentClass(() => generate) };
});

type Stats = {
  enabled: boolean;
  layers: { redis: { entries: number } };
  scopes: { llm: { writes: number; redis: { hits: number } } };
};

describe('cache', () => {
  let flow: Flow;
  let agentId: string;

  beforeEach(async () => {
    generate.mockReset();
    generate.mockResolvedValue(say('Cached answer'));
    flow = await bootFlow({ cache: true });
    agentId = await flow.createAgent();
  });
  afterEach(() => flow.close());

  const ask = (input: string) =>
    flow.api.post(`/agents/${agentId}/run`).send({ input });
  const stats = async () =>
    (await flow.api.get('/cache/stats').expect(200)).body as Stats;

  it('[flow:cache] answers a repeated question from the cache without calling the model', async () => {
    expect((await ask('Same question').expect(200)).body).toEqual({
      output: 'Cached answer',
    });
    expect((await ask('Same question').expect(200)).body).toEqual({
      output: 'Cached answer',
    });
    expect(generate).toHaveBeenCalledTimes(1);
    const runs = await flow.history(agentId);
    const served = runs.flatMap((view: RunView) =>
      view.transitions.map((step) => step.cache),
    );
    expect(served).toContain('redis');
    const current = await stats();
    expect(current.scopes.llm.writes).toBe(1);
    expect(current.scopes.llm.redis.hits).toBe(1);
  });

  it('[flow:cache] misses for another question and after the instructions change', async () => {
    await ask('First question').expect(200);
    await ask('Second question').expect(200);
    expect(generate).toHaveBeenCalledTimes(2);
    await flow.api
      .patch(`/agents/${agentId}`)
      .send({ instructions: 'You now answer in French.' })
      .expect(200);
    await ask('First question').expect(200);
    expect(generate).toHaveBeenCalledTimes(3);
  });

  it('[flow:cache] never stores an empty reply', async () => {
    generate.mockResolvedValue(say('   '));
    await ask('Empty please');
    await ask('Empty please');
    expect(generate).toHaveBeenCalledTimes(2);
    expect((await stats()).layers.redis.entries).toBe(0);
  });

  it('[flow:cache] clears the entries of the account on request', async () => {
    await ask('Remember me').expect(200);
    expect((await stats()).layers.redis.entries).toBe(1);
    const cleared = await flow.api.delete('/cache').expect(200);
    expect(cleared.body).toEqual({ removed: { redis: 1, postgres: 1 } });
    expect((await stats()).layers.redis.entries).toBe(0);
    await ask('Remember me').expect(200);
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('[flow:cache] refuses to clear an unknown scope', async () => {
    await flow.api.delete('/cache?scope=everything').expect(400);
  });
});
