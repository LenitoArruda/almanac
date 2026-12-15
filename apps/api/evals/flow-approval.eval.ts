import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bootFlow,
  callTool,
  finish,
  promptOf,
  say,
  type Flow,
  type RunView,
} from './flow-helpers.js';

// Spec 019, CA1: plan approval. An agent that requires approval only plans; a
// human then approves (the agent runs) or rejects (nothing runs).
const generate = vi.fn();
vi.mock('@mastra/core/agent', async () => {
  const { mockAgentClass } =
    await import('../src/modules/agents/agent-model.testing.js');
  return { Agent: mockAgentClass(() => generate) };
});

describe('approval', () => {
  let flow: Flow;
  let agentId: string;

  beforeEach(async () => {
    generate.mockReset();
    flow = await bootFlow();
    agentId = await flow.createAgent({
      requiresApproval: true,
      executionMode: 'loop',
      tools: ['get_temperature'],
    });
  });
  afterEach(() => flow.close());

  const park = async () => {
    generate.mockResolvedValueOnce(
      say('1. Check the temperature.\n2. Report it.'),
    );
    const response = await flow.api
      .post(`/agents/${agentId}/run`)
      .send({ input: 'Weather report' })
      .expect(202);
    return response.body as { runId: string; status: string; plan: string };
  };
  const viewOf = async (runId: string) =>
    (await flow.history(agentId)).find((item) => item.id === runId) as RunView;

  it('[flow:approval-approve] parks the run with a plan: no tool runs and the human decides', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const parked = await park();
    expect(parked).toMatchObject({ status: 'awaiting_approval' });
    expect(parked.plan).toContain('Check the temperature');
    expect(generate).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await viewOf(parked.runId)).toMatchObject({
      status: 'awaiting_approval',
      state: 'awaiting_approval',
      plan: parked.plan,
    });
  });

  it('[flow:approval-approve] runs the agent with the approved plan and records who decided', async () => {
    const parked = await park();
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              current: { time: '2026-01-01T00:00', temperature_2m: 19 },
              current_units: { temperature_2m: '°C' },
            }),
          ),
        ),
      ),
    );
    generate
      .mockResolvedValueOnce(
        callTool('get_temperature', { latitude: 1, longitude: 2 }),
      )
      .mockResolvedValueOnce(finish('It is 19 degrees.'));
    const approved = await flow.api
      .post(`/agents/${agentId}/runs/${parked.runId}/approve`)
      .expect(200);
    expect(approved.body).toEqual({ output: 'It is 19 degrees.' });
    // The execution is shown the plan the human approved.
    expect(promptOf(generate.mock.calls[1])).toContain('Check the temperature');
    expect(await viewOf(parked.runId)).toMatchObject({
      status: 'succeeded',
      approvalDecision: 'approved',
      output: 'It is 19 degrees.',
    });
  });

  it('[flow:approval-reject] rejects the plan: nothing runs, the reason is kept and it cannot be approved later', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const parked = await park();
    const rejected = await flow.api
      .post(`/agents/${agentId}/runs/${parked.runId}/reject`)
      .send({ reason: 'Too risky' })
      .expect(200);
    expect(rejected.body).toEqual({ status: 'rejected' });
    expect(generate).toHaveBeenCalledTimes(1);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(await viewOf(parked.runId)).toMatchObject({
      status: 'rejected',
      approvalDecision: 'rejected',
    });
    await flow.api
      .post(`/agents/${agentId}/runs/${parked.runId}/approve`)
      .expect(409);
    await flow.api
      .post(`/agents/${agentId}/runs/${parked.runId}/reject`)
      .send({})
      .expect(409);
  });

  it('[flow:approval-approve] decides a run once: a second approval is refused', async () => {
    const parked = await park();
    generate.mockResolvedValueOnce(finish('Done.'));
    await flow.api
      .post(`/agents/${agentId}/runs/${parked.runId}/approve`)
      .expect(200);
    await flow.api
      .post(`/agents/${agentId}/runs/${parked.runId}/approve`)
      .expect(409);
  });

  it('[flow:approval-reject] answers 404 for a run that does not exist and 400 for a bad reason', async () => {
    const parked = await park();
    await flow.api
      .post(
        `/agents/${agentId}/runs/00000000-0000-4000-8000-000000000000/approve`,
      )
      .expect(404);
    await flow.api
      .post(`/agents/${agentId}/runs/not-a-run/reject`)
      .send({})
      .expect(404);
    await flow.api
      .post(`/agents/${agentId}/runs/${parked.runId}/reject`)
      .send({ reason: 'x'.repeat(501) })
      .expect(400);
  });
});
