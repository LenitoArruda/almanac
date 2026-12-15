import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bootFlow,
  finish,
  say,
  type AgentView,
  type Flow,
} from './flow-helpers.js';

// Spec 019, CA1: the ways a run starts without a person at the keyboard: an
// agent chained to another, a webhook and a cron schedule. The scheduler is the
// real one, but the clock never fires a job: the eval fires it by hand.
const generate = vi.fn();
vi.mock('@mastra/core/agent', async () => {
  const { mockAgentClass } =
    await import('../src/modules/agents/agent-model.testing.js');
  return { Agent: mockAgentClass(() => generate) };
});

describe('triggers', () => {
  let flow: Flow;

  beforeEach(async () => {
    generate.mockReset();
    generate.mockResolvedValue(say('Handled.'));
    flow = await bootFlow({ realTriggers: true });
  });
  afterEach(() => flow.close());

  const agentOf = async (id: string) =>
    (await flow.api.get(`/agents/${id}`).expect(200)).body as AgentView;
  const cronName = (id: string) => `agent-cron-${id}`;

  describe('chain', () => {
    it('[flow:chain] feeds the output of an agent to the next one, which records where it came from', async () => {
      const next = await flow.createAgent({ name: 'Next in chain' });
      const first = await flow.createAgent({
        name: 'First in chain',
        trigger: { agent: { enabled: true, agentId: next } },
      });
      generate
        .mockResolvedValueOnce(say('Output of the first agent'))
        .mockResolvedValueOnce(say('Output of the next agent'));
      const response = await flow.api
        .post(`/agents/${first}/run`)
        .send({ input: 'Start the chain' })
        .expect(200);
      // The caller gets the first agent's answer; the next one runs on its own.
      expect(response.body).toEqual({ output: 'Output of the first agent' });
      await vi.waitFor(async () => {
        expect(await flow.history(next)).toHaveLength(1);
      });
      expect((await flow.history(next))[0]).toMatchObject({
        source: 'agent',
        input: 'Output of the first agent',
      });
      expect((await flow.history(next))[0]).toMatchObject({
        originAgentId: first,
      });
    });

    it('[flow:chain] does not start the next agent when the first one fails', async () => {
      const next = await flow.createAgent({ name: 'Next in chain' });
      const first = await flow.createAgent({
        name: 'First in chain',
        trigger: { agent: { enabled: true, agentId: next } },
      });
      generate.mockRejectedValue(new Error('provider down'));
      await flow.api
        .post(`/agents/${first}/run`)
        .send({ input: 'Start' })
        .expect(502);
      expect(await flow.history(next)).toEqual([]);
    });

    it('[flow:chain] refuses a chain that points at itself, at a draft agent or closes a cycle', async () => {
      const draft = await flow.createAgent({
        name: 'Draft target',
        status: 'draft',
      });
      const first = await flow.createAgent({ name: 'Cycle start' });
      const second = await flow.createAgent({
        name: 'Cycle end',
        trigger: { agent: { enabled: true, agentId: first } },
      });
      const refuse = async (id: string, target: string) =>
        flow.api
          .patch(`/agents/${id}`)
          .send({ trigger: { agent: { enabled: true, agentId: target } } })
          .expect(400);
      await refuse(first, first);
      await refuse(first, draft);
      await refuse(first, second);
    });
  });

  describe('webhook', () => {
    it('[flow:webhook] accepts a call with the secret token and no session, and runs the agent with the payload', async () => {
      const id = await flow.createAgent({
        trigger: { webhook: { enabled: true } },
      });
      const token = (await agentOf(id)).trigger?.webhook?.token ?? '';
      const response = await request(flow.env.http())
        .post(`/webhooks/agents/${token}`)
        .send({ event: 'order.created', orderId: 42 })
        .expect(202);
      expect(response.body).toEqual({ accepted: true, agentId: id });
      await vi.waitFor(async () => {
        expect(await flow.history(id)).toHaveLength(1);
      });
      const [view] = await flow.history(id);
      expect(view).toMatchObject({ source: 'webhook', status: 'succeeded' });
      expect(view?.input).toContain('order.created');
    });

    it('[flow:webhook] answers 404 to an unknown token and once the webhook is turned off', async () => {
      const id = await flow.createAgent({
        trigger: { webhook: { enabled: true } },
      });
      const token = (await agentOf(id)).trigger?.webhook?.token ?? '';
      await request(flow.env.http())
        .post('/webhooks/agents/not-a-real-token')
        .send({})
        .expect(404);
      await flow.api
        .patch(`/agents/${id}`)
        .send({
          trigger: { cron: { enabled: true, expression: '0 3 * * *' } },
        })
        .expect(200);
      await request(flow.env.http())
        .post(`/webhooks/agents/${token}`)
        .send({})
        .expect(404);
      expect(generate).not.toHaveBeenCalled();
    });

    it('[flow:webhook] answers 404 for a stored webhook that is turned off', async () => {
      const id = await flow.createAgent({
        trigger: { webhook: { enabled: true } },
      });
      const stored = flow.env.agents.agents.get(id);
      const token = stored?.trigger?.webhook?.token ?? '';
      flow.env.agents.agents.set(id, {
        ...(stored as NonNullable<typeof stored>),
        trigger: { webhook: { enabled: false, token } },
      });
      await request(flow.env.http())
        .post(`/webhooks/agents/${token}`)
        .send({})
        .expect(404);
      expect(generate).not.toHaveBeenCalled();
    });
  });

  describe('cron', () => {
    it('[flow:cron] registers a schedule for the agent, runs it with the configured prompt and unregisters it on delete', async () => {
      const id = await flow.createAgent({
        trigger: {
          cron: {
            enabled: true,
            expression: '0 9 * * *',
            prompt: 'Daily report',
          },
        },
      });
      expect(flow.env.scheduler.doesExist('cron', cronName(id))).toBe(true);
      const job = flow.env.scheduler.getCronJob(cronName(id));
      await job.fireOnTick();
      await vi.waitFor(async () => {
        expect(await flow.history(id)).toHaveLength(1);
      });
      expect((await flow.history(id))[0]).toMatchObject({
        source: 'cron',
        input: 'Daily report',
        status: 'succeeded',
      });

      await flow.api.delete(`/agents/${id}`).expect(204);
      expect(flow.env.scheduler.doesExist('cron', cronName(id))).toBe(false);
    });

    it('[flow:cron] replaces the schedule when the trigger changes and drops it when the cron is off', async () => {
      const id = await flow.createAgent({
        trigger: { cron: { enabled: true, expression: '0 9 * * *' } },
      });
      const before = flow.env.scheduler.getCronJob(cronName(id));
      await flow.api
        .patch(`/agents/${id}`)
        .send({
          trigger: { cron: { enabled: true, expression: '30 6 * * *' } },
        })
        .expect(200);
      expect(flow.env.scheduler.getCronJob(cronName(id))).not.toBe(before);
      await flow.api.patch(`/agents/${id}`).send({ trigger: null }).expect(200);
      expect(flow.env.scheduler.doesExist('cron', cronName(id))).toBe(false);
    });

    it('[flow:cron] a firing that fails does not stop the schedule', async () => {
      const id = await flow.createAgent({
        trigger: { cron: { enabled: true, expression: '0 9 * * *' } },
      });
      const job = flow.env.scheduler.getCronJob(cronName(id));
      generate.mockRejectedValueOnce(new Error('provider down'));
      generate.mockResolvedValueOnce(finish('Second firing worked.'));
      await job.fireOnTick();
      await vi.waitFor(async () => {
        expect(await flow.history(id)).toHaveLength(1);
      });
      await job.fireOnTick();
      await vi.waitFor(async () => {
        expect(await flow.history(id)).toHaveLength(2);
      });
      expect((await flow.history(id)).map((view) => view.status)).toEqual([
        'failed',
        'succeeded',
      ]);
      expect(flow.env.scheduler.doesExist('cron', cronName(id))).toBe(true);
    });
  });
});
