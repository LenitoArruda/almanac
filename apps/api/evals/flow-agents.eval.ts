import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createEvalApp, signUpAndLogin, type EvalApp } from './harness.js';
import { as, type Account, type AgentView } from './flow-helpers.js';

// Spec 019, CA1: the agent lifecycle over HTTP. A flow tag in a test title claims a flow
// the coverage eval requires (see flows.ts).
describe('agent lifecycle', () => {
  let env: EvalApp;
  let a: Account;
  let api: ReturnType<typeof as>;

  beforeAll(async () => {
    env = await createEvalApp();
    a = await signUpAndLogin(env, 'agents@example.com');
    api = as(env, a);
  });
  afterAll(() => env.close());

  const create = async (body: object) =>
    (await api.post('/agents').send(body)).body as AgentView;

  it('[flow:agent-create] creates an agent with safe defaults and returns it', async () => {
    const response = await api
      .post('/agents')
      .send({ name: 'Writer', instructions: 'Write short notes.' })
      .expect(201);
    expect(response.body).toMatchObject({
      name: 'Writer',
      instructions: 'Write short notes.',
      status: 'draft',
      tools: [],
      executionMode: 'single_shot',
      requiresApproval: false,
      trigger: null,
    });
    expect((response.body as AgentView).id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('[flow:agent-create] gives a webhook agent its own secret token', async () => {
    const first = await create({
      name: 'Hook one',
      instructions: 'Handle events.',
      trigger: { webhook: { enabled: true } },
    });
    const second = await create({
      name: 'Hook two',
      instructions: 'Handle events.',
      trigger: { webhook: { enabled: true } },
    });
    expect(first.trigger?.webhook?.token).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.trigger?.webhook?.token).not.toBe(
      second.trigger?.webhook?.token,
    );
  });

  it.each([
    ['an empty name', { name: ' ', instructions: 'x' }],
    ['missing instructions', { name: 'No instructions' }],
    ['an unknown field', { name: 'Odd', instructions: 'x', admin: true }],
    [
      'an unknown tool',
      {
        name: 'Odd',
        instructions: 'x',
        executionMode: 'loop',
        tools: ['teleport'],
      },
    ],
    [
      'tools in single shot mode',
      { name: 'Odd', instructions: 'x', tools: ['get_temperature'] },
    ],
    [
      'a temperature out of range',
      { name: 'Odd', instructions: 'x', temperature: 9 },
    ],
    [
      'an invalid cron expression',
      {
        name: 'Odd',
        instructions: 'x',
        trigger: { cron: { enabled: true, expression: 'not a cron' } },
      },
    ],
  ])(
    '[flow:agent-create] refuses %s with 400 and saves nothing',
    async (_name, body) => {
      const before = env.agents.agents.size;
      await api.post('/agents').send(body).expect(400);
      expect(env.agents.agents.size).toBe(before);
    },
  );

  it('[flow:agent-read] lists the agents of the account and fetches one by id', async () => {
    const mine = await create({
      name: 'Readable',
      instructions: 'Be readable.',
    });
    const list = await api.get('/agents').expect(200);
    expect((list.body as AgentView[]).map((item) => item.id)).toContain(
      mine.id,
    );
    const one = await api.get(`/agents/${mine.id}`).expect(200);
    expect(one.body).toMatchObject({ id: mine.id, name: 'Readable' });
  });

  it('[flow:agent-read] answers 404 for an unknown or malformed id', async () => {
    await api.get('/agents/00000000-0000-4000-8000-000000000000').expect(404);
    await api.get('/agents/not-an-id').expect(404);
  });

  it('[flow:agent-update] changes only the fields sent and keeps the webhook token', async () => {
    const mine = await create({
      name: 'Editable',
      instructions: 'Original.',
      trigger: { webhook: { enabled: true } },
    });
    const updated = await api
      .patch(`/agents/${mine.id}`)
      .send({ instructions: 'Changed.', status: 'active', temperature: 0.2 })
      .expect(200);
    expect(updated.body).toMatchObject({
      name: 'Editable',
      instructions: 'Changed.',
      status: 'active',
      temperature: 0.2,
    });
    expect((updated.body as AgentView).trigger?.webhook?.token).toBe(
      mine.trigger?.webhook?.token,
    );
    const again = await api.get(`/agents/${mine.id}`).expect(200);
    expect(again.body).toMatchObject({ instructions: 'Changed.' });
  });

  it('[flow:agent-update] keeps the same webhook token when the trigger is saved again', async () => {
    const mine = await create({
      name: 'Stable hook',
      instructions: 'Handle events.',
      trigger: { webhook: { enabled: true } },
    });
    const saved = await api
      .patch(`/agents/${mine.id}`)
      .send({ trigger: { webhook: { enabled: true } } })
      .expect(200);
    expect((saved.body as AgentView).trigger?.webhook?.token).toBe(
      mine.trigger?.webhook?.token,
    );
  });

  it('[flow:agent-update] refuses an empty or invalid update and a missing agent', async () => {
    const mine = await create({ name: 'Stable', instructions: 'Stay.' });
    await api.patch(`/agents/${mine.id}`).send({}).expect(400);
    await api
      .patch(`/agents/${mine.id}`)
      .send({ status: 'archived' })
      .expect(400);
    await api
      .patch('/agents/00000000-0000-4000-8000-000000000000')
      .send({ name: 'Ghost' })
      .expect(404);
    expect(env.agents.agents.get(mine.id)?.instructions).toBe('Stay.');
  });

  it('[flow:agent-delete] removes the agent for good and answers 404 afterwards', async () => {
    const mine = await create({ name: 'Doomed', instructions: 'Go away.' });
    await api.delete(`/agents/${mine.id}`).expect(204);
    await api.get(`/agents/${mine.id}`).expect(404);
    await api.delete(`/agents/${mine.id}`).expect(404);
    const list = await api.get('/agents').expect(200);
    expect((list.body as AgentView[]).map((item) => item.id)).not.toContain(
      mine.id,
    );
  });
});
