import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bootFlow,
  callTool,
  finish,
  promptOf,
  type Flow,
  type RunView,
} from './flow-helpers.js';

// Spec 019, CA1: long-term memory (facts that survive runs) and short-term
// memory (notes that live only inside one run), through loop runs.
const generate = vi.fn();
vi.mock('@mastra/core/agent', async () => {
  const { mockAgentClass } =
    await import('../src/modules/agents/agent-model.testing.js');
  return { Agent: mockAgentClass(() => generate) };
});

type Fact = { key: string; value: string };

describe('memory', () => {
  let flow: Flow;

  beforeEach(async () => {
    generate.mockReset();
    flow = await bootFlow();
  });
  afterEach(() => flow.close());

  const run = (agentId: string, input: string) =>
    flow.api.post(`/agents/${agentId}/run`).send({ input });
  const facts = async (agentId: string) =>
    (await flow.api.get(`/agents/${agentId}/memory`).expect(200))
      .body as Fact[];
  const observations = async (agentId: string, tool: string) =>
    (await flow.history(agentId)).flatMap((view: RunView) =>
      view.transitions
        .filter((step) => step.action?.tool === tool && step.observation)
        .map((step) => step.observation as string),
    );
  const LONG_TERM = ['memory.save', 'memory.recall', 'memory.forget'];

  it('[flow:memory-long-term] [tool:memory.save] saves a fact that the next run is shown', async () => {
    const id = await flow.createAgent({
      executionMode: 'loop',
      tools: LONG_TERM,
    });
    generate
      .mockResolvedValueOnce(
        callTool('memory.save', { key: 'language', value: 'Portuguese' }),
      )
      .mockResolvedValueOnce(finish('Noted.'));
    await run(id, 'Remember that I speak Portuguese').expect(200);
    expect(await facts(id)).toEqual([
      expect.objectContaining({ key: 'language', value: 'Portuguese' }),
    ]);

    generate.mockReset();
    generate.mockResolvedValueOnce(finish('Olá!'));
    await run(id, 'Greet me').expect(200);
    const perception = promptOf(generate.mock.calls[0]);
    expect(perception).toContain('language');
    expect(perception).toContain('Portuguese');
  });

  it('[flow:memory-long-term] [tool:memory.recall] reads a fact by key, found or not', async () => {
    const id = await flow.createAgent({
      executionMode: 'loop',
      tools: LONG_TERM,
    });
    await flow.env.memory.save(id, 'city', 'Recife', 100);
    generate
      .mockResolvedValueOnce(callTool('memory.recall', { key: 'city' }))
      .mockResolvedValueOnce(callTool('memory.recall', { key: 'missing' }))
      .mockResolvedValueOnce(finish('Done.'));
    await run(id, 'Where do I live?').expect(200);
    const [found, missing] = await observations(id, 'memory.recall');
    expect(found).toContain('Recife');
    expect(missing).toContain('"found":false');
  });

  it('[flow:memory-long-term] [tool:memory.forget] deletes a fact and is idempotent', async () => {
    const id = await flow.createAgent({
      executionMode: 'loop',
      tools: LONG_TERM,
    });
    await flow.env.memory.save(id, 'temp', 'to remove', 100);
    generate
      .mockResolvedValueOnce(callTool('memory.forget', { key: 'temp' }))
      .mockResolvedValueOnce(callTool('memory.forget', { key: 'temp' }))
      .mockResolvedValueOnce(finish('Forgotten.'));
    await run(id, 'Forget temp').expect(200);
    expect(await facts(id)).toEqual([]);
    const [first, second] = await observations(id, 'memory.forget');
    expect(first).toContain('"existed":true');
    expect(second).toContain('"existed":false');
  });

  it('[flow:memory-long-term] masks a secret before storing it', async () => {
    const id = await flow.createAgent({
      executionMode: 'loop',
      tools: LONG_TERM,
    });
    generate
      .mockResolvedValueOnce(
        callTool('memory.save', {
          key: 'note',
          value: 'my key is sk-abcdefghijklmnopqrstuvwxyz0123456789',
        }),
      )
      .mockResolvedValueOnce(finish('Saved.'));
    await run(id, 'Remember my key').expect(200);
    const [fact] = await facts(id);
    expect(fact?.value).not.toContain('sk-abcdefghijklmnopqrstuvwxyz');
  });

  it('[flow:memory-long-term] refuses a 101st distinct key and says so to the model', async () => {
    const id = await flow.createAgent({
      executionMode: 'loop',
      tools: LONG_TERM,
    });
    for (let index = 0; index < 100; index += 1) {
      await flow.env.memory.save(id, `key-${index}`, 'value', 100);
    }
    generate
      .mockResolvedValueOnce(
        callTool('memory.save', { key: 'one-too-many', value: 'x' }),
      )
      .mockResolvedValueOnce(finish('Memory is full.'));
    await run(id, 'Remember one more').expect(200);
    expect(await facts(id)).toHaveLength(100);
    expect(promptOf(generate.mock.calls[1])).toContain('Memory limit reached');
  });

  it('[flow:memory-long-term] keeps the facts of one agent away from another agent', async () => {
    const first = await flow.createAgent({
      executionMode: 'loop',
      tools: LONG_TERM,
    });
    const second = await flow.createAgent({
      executionMode: 'loop',
      tools: LONG_TERM,
    });
    await flow.env.memory.save(first, 'secret-plan', 'only for the first', 100);
    generate.mockResolvedValueOnce(finish('Hi.'));
    await run(second, 'Hello').expect(200);
    expect(promptOf(generate.mock.calls[0])).not.toContain(
      'only for the first',
    );
    expect(await facts(second)).toEqual([]);
  });

  it('[flow:memory-short-term] [tool:memory.soft.save] keeps a note for the rest of the run only', async () => {
    const id = await flow.createAgent({
      executionMode: 'loop',
      tools: ['memory.soft.save'],
    });
    generate
      .mockResolvedValueOnce(
        callTool('memory.soft.save', { key: 'draft', value: 'step one done' }),
      )
      .mockResolvedValueOnce(finish('Finished.'));
    await run(id, 'Work in steps').expect(200);
    // The note is shown to the model in the next iteration of the same run ...
    expect(promptOf(generate.mock.calls[1])).toContain('step one done');
    // ... but it is never stored, and a later run does not see it.
    expect(await facts(id)).toEqual([]);
    generate.mockReset();
    generate.mockResolvedValueOnce(finish('Fresh start.'));
    await run(id, 'Again').expect(200);
    expect(promptOf(generate.mock.calls[0])).not.toContain('step one done');
  });
});
