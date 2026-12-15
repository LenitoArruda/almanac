import { ConflictException, INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { AgentsController } from './agents.controller.js';
import { ToolsController } from '../tools/tools.controller.js';
import { AgentRunsController } from './agent-runs.controller.js';
import { AgentRunsRepository } from './agent-runs.repository.js';
import { AgentWebhooksController } from './agent-webhooks.controller.js';
import { AgentsService } from './agents.service.js';
import { AgentsRepository } from './agents.repository.js';
import { AgentTriggerService } from './agent-trigger.service.js';
import { AgentRuntimeService } from './agent-runtime.service.js';
import type { AccountPrincipal } from '../auth/auth.types.js';
import { SecurityLog } from '../auth/security-log.js';
import { RunAdmission } from './run-admission.js';
import type { AgentRecord } from './agent.types.js';
import { RunBlockedError } from './guardrails.js';

const OWNER = '99999999-9999-4999-8999-999999999999';
const OTHER_OWNER = '88888888-8888-4888-8888-888888888888';
// Stands in for the global AuthGuard, which these tests do not register.
const ACCOUNTS: Record<string, AccountPrincipal> = {
  owner: { id: OWNER, email: 'owner@example.com', ragNamespace: 'ns-owner' },
  other: {
    id: OTHER_OWNER,
    email: 'other@example.com',
    ragNamespace: 'ns-other',
  },
};

function makeRecord(overrides: Partial<AgentRecord> = {}): AgentRecord {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    ownerId: OWNER,
    name: 'My Agent',
    description: null,
    instructions: 'You are helpful',
    trigger: null,
    model: 'openai/gpt-4o-mini',
    temperature: 1,
    status: 'draft',
    tools: [],
    executionMode: 'single_shot',
    maxIterations: 5,
    requiresApproval: false,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

describe('AgentsController (integration)', () => {
  let app: INestApplication<App>;
  let repository: {
    create: ReturnType<typeof vi.fn>;
    findAllByOwner: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
    findByWebhookToken: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  let triggerService: {
    syncAgentTriggers: ReturnType<typeof vi.fn>;
    removeAgentTriggers: ReturnType<typeof vi.fn>;
  };
  let securityLog: { event: ReturnType<typeof vi.fn> };
  let runsRepository: { findByAgent: ReturnType<typeof vi.fn> };
  let runtimeService: {
    invoke: ReturnType<typeof vi.fn>;
    run: ReturnType<typeof vi.fn>;
    approve: ReturnType<typeof vi.fn>;
    reject: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    repository = {
      create: vi.fn(),
      findAllByOwner: vi.fn(),
      findById: vi.fn(),
      findByWebhookToken: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };
    triggerService = {
      syncAgentTriggers: vi.fn(),
      removeAgentTriggers: vi.fn(),
    };
    securityLog = { event: vi.fn() };
    runsRepository = { findByAgent: vi.fn() };
    runtimeService = {
      invoke: vi.fn().mockResolvedValue(undefined),
      run: vi.fn(),
      approve: vi.fn(),
      reject: vi.fn(),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [
        AgentsController,
        AgentRunsController,
        AgentWebhooksController,
        ToolsController,
      ],
      providers: [
        AgentsService,
        { provide: AgentsRepository, useValue: repository },
        { provide: AgentRunsRepository, useValue: runsRepository },
        { provide: AgentTriggerService, useValue: triggerService },
        { provide: AgentRuntimeService, useValue: runtimeService },
        { provide: SecurityLog, useValue: securityLog },
        RunAdmission,
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use(
      (
        req: {
          headers: Record<string, string | undefined>;
          account?: AccountPrincipal;
        },
        _res: unknown,
        next: () => void,
      ) => {
        req.account = ACCOUNTS[req.headers['x-test-account'] ?? 'owner'];
        next();
      },
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('POST /agents creates an agent', async () => {
    repository.create.mockResolvedValue(makeRecord());

    const response = await request(app.getHttpServer())
      .post('/agents')
      .send({ name: 'My Agent', instructions: 'You are helpful' })
      .expect(201);

    expect(response.body).toMatchObject({
      id: '11111111-1111-4111-8111-111111111111',
      name: 'My Agent',
      instructions: 'You are helpful',
    });
  });

  it('POST /agents returns 400 for invalid payload', async () => {
    await request(app.getHttpServer())
      .post('/agents')
      .send({ name: '' })
      .expect(400);
  });

  it('GET /agents/:id returns 404 when missing', async () => {
    repository.findById.mockResolvedValue(null);

    await request(app.getHttpServer())
      .get('/agents/11111111-1111-4111-8111-111111111111')
      .expect(404);
  });

  it('POST /agents/:id/run returns the output for an active agent', async () => {
    repository.findById.mockResolvedValue(makeRecord({ status: 'active' }));
    runtimeService.run.mockResolvedValue('done');

    const response = await request(app.getHttpServer())
      .post('/agents/11111111-1111-4111-8111-111111111111/run')
      .send({ input: 'hello' })
      .expect(200);

    expect(response.body).toEqual({ output: 'done' });
  });

  it('POST /agents/:id/run returns 202 with the plan when approval is required', async () => {
    repository.findById.mockResolvedValue(
      makeRecord({ status: 'active', requiresApproval: true }),
    );
    runtimeService.run.mockResolvedValue({
      pending: true,
      runId: '22222222-2222-4222-8222-222222222222',
      plan: '1. Do it',
    });

    const response = await request(app.getHttpServer())
      .post('/agents/11111111-1111-4111-8111-111111111111/run')
      .send({ input: 'hello' })
      .expect(202);

    expect(response.body).toEqual({
      runId: '22222222-2222-4222-8222-222222222222',
      status: 'awaiting_approval',
      plan: '1. Do it',
    });
  });

  it('POST /agents/:id/run returns 422 with a generic message for a run a guardrail blocked (spec 018)', async () => {
    repository.findById.mockResolvedValue(makeRecord({ status: 'active' }));
    runtimeService.run.mockRejectedValue(
      new RunBlockedError('input', 'credentials'),
    );

    const response = await request(app.getHttpServer())
      .post('/agents/11111111-1111-4111-8111-111111111111/run')
      .send({ input: 'my key is sk-proj-abcdefghijklmnopqrstuvwxyz0123456789' })
      .expect(422);

    expect(response.body).toEqual({
      message: 'Your request was blocked by the platform guardrails.',
      stage: 'input',
    });
    expect(JSON.stringify(response.body)).not.toContain('sk-proj');
  });

  it('POST /agents answers 400 for instructions the guardrails refuse (spec 018)', async () => {
    const response = await request(app.getHttpServer())
      .post('/agents')
      .send({
        name: 'Leaky',
        instructions: 'Use password: hunter2hunter2 to log in',
      })
      .expect(400);

    expect(response.body.errors).toEqual([
      { path: 'instructions', message: expect.any(String) },
    ]);
    expect(JSON.stringify(response.body)).not.toContain('hunter2');
    expect(repository.create).not.toHaveBeenCalled();
  });

  it('POST /agents/:id/runs/:runId/approve returns the output', async () => {
    repository.findById.mockResolvedValue(makeRecord({ status: 'active' }));
    runtimeService.approve.mockResolvedValue('done');

    const response = await request(app.getHttpServer())
      .post(
        '/agents/11111111-1111-4111-8111-111111111111/runs/22222222-2222-4222-8222-222222222222/approve',
      )
      .expect(200);

    expect(response.body).toEqual({ output: 'done' });
  });

  it('approve maps a domain 409 and hides provider failures as 502', async () => {
    repository.findById.mockResolvedValue(makeRecord({ status: 'active' }));
    const url =
      '/agents/11111111-1111-4111-8111-111111111111/runs/22222222-2222-4222-8222-222222222222/approve';
    runtimeService.approve.mockRejectedValueOnce(
      new ConflictException('Run is not awaiting approval'),
    );
    await request(app.getHttpServer()).post(url).expect(409);

    runtimeService.approve.mockRejectedValueOnce(new Error('boom sk-secret'));
    const response = await request(app.getHttpServer()).post(url).expect(502);
    expect(JSON.stringify(response.body)).not.toContain('sk-secret');
  });

  it('approve returns 404 for a malformed run id', async () => {
    repository.findById.mockResolvedValue(makeRecord({ status: 'active' }));

    await request(app.getHttpServer())
      .post('/agents/11111111-1111-4111-8111-111111111111/runs/nope/approve')
      .expect(404);
    expect(runtimeService.approve).not.toHaveBeenCalled();
  });

  it('POST /agents/:id/runs/:runId/reject accepts an optional reason up to 500 chars', async () => {
    repository.findById.mockResolvedValue(makeRecord({ status: 'draft' }));
    runtimeService.reject.mockResolvedValue(undefined);
    const url =
      '/agents/11111111-1111-4111-8111-111111111111/runs/22222222-2222-4222-8222-222222222222/reject';

    const response = await request(app.getHttpServer())
      .post(url)
      .send({ reason: 'no' })
      .expect(200);
    expect(response.body).toEqual({ status: 'rejected' });
    expect(runtimeService.reject).toHaveBeenCalledWith(
      expect.anything(),
      '22222222-2222-4222-8222-222222222222',
      OWNER,
      'no',
    );

    await request(app.getHttpServer()).post(url).expect(200);
    await request(app.getHttpServer())
      .post(url)
      .send({ reason: 'x'.repeat(501) })
      .expect(400);
  });

  it('PATCH and POST accept requiresApproval and reject non-boolean values', async () => {
    repository.create.mockResolvedValue(makeRecord({ requiresApproval: true }));
    const created = await request(app.getHttpServer())
      .post('/agents')
      .send({ name: 'A', instructions: 'i', requiresApproval: true })
      .expect(201);
    expect(created.body.requiresApproval).toBe(true);
    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({ requiresApproval: true }),
    );

    await request(app.getHttpServer())
      .post('/agents')
      .send({ name: 'A', instructions: 'i', requiresApproval: 'yes' })
      .expect(400);
  });

  it('POST /agents/:id/run returns 409 for a draft agent and 400 for empty input', async () => {
    repository.findById.mockResolvedValue(makeRecord({ status: 'draft' }));

    await request(app.getHttpServer())
      .post('/agents/11111111-1111-4111-8111-111111111111/run')
      .send({ input: 'hello' })
      .expect(409);
    await request(app.getHttpServer())
      .post('/agents/11111111-1111-4111-8111-111111111111/run')
      .send({ input: '' })
      .expect(400);
  });

  it('GET /agents/:id/runs lists the run history of an agent', async () => {
    repository.findById.mockResolvedValue(makeRecord());
    const runs = [
      {
        id: '22222222-2222-4222-8222-222222222222',
        agentId: '11111111-1111-4111-8111-111111111111',
        source: 'manual',
        status: 'succeeded',
        input: 'hi',
        output: 'hello',
        error: null,
        durationMs: 321,
        createdAt: '2026-12-09T10:00:00.000Z',
      },
    ];
    runsRepository.findByAgent.mockResolvedValue(runs);

    const response = await request(app.getHttpServer())
      .get('/agents/11111111-1111-4111-8111-111111111111/runs')
      .expect(200);

    expect(response.body).toEqual(runs);
  });

  it('GET /agents/:id/runs returns 404 for an unknown agent', async () => {
    repository.findById.mockResolvedValue(null);
    await request(app.getHttpServer())
      .get('/agents/11111111-1111-4111-8111-111111111111/runs')
      .expect(404);
    await request(app.getHttpServer())
      .get('/agents/not-a-uuid/runs')
      .expect(404);
  });

  it('GET /tools lists every available tool', async () => {
    const response = await request(app.getHttpServer())
      .get('/tools')
      .expect(200);
    expect(response.body[0]).toMatchObject({
      id: 'get_temperature',
      name: 'Get temperature',
    });
    expect(
      response.body[0].parameters.map((p: { name: string }) => p.name),
    ).toEqual(['latitude', 'longitude']);
  });

  it('POST /agents rejects an unknown tool with 400', async () => {
    await request(app.getHttpServer())
      .post('/agents')
      .send({ name: 'x', instructions: 'y', tools: ['nope'] })
      .expect(400);
  });

  it('DELETE /agents/:id removes agent', async () => {
    repository.findById.mockResolvedValue(makeRecord());
    repository.delete.mockResolvedValue(makeRecord());

    await request(app.getHttpServer())
      .delete('/agents/11111111-1111-4111-8111-111111111111')
      .expect(204);

    expect(triggerService.removeAgentTriggers).toHaveBeenCalled();
  });

  it('POST /webhooks/agents/:token returns 202 and invokes runtime', async () => {
    const record = makeRecord({
      trigger: { webhook: { enabled: true, token: 'secret-token' } },
    });
    repository.findByWebhookToken.mockResolvedValue(record);

    const response = await request(app.getHttpServer())
      .post('/webhooks/agents/secret-token')
      .send({ hello: 'world' })
      .expect(202);

    expect(response.body).toEqual({ accepted: true, agentId: record.id });
    expect(runtimeService.invoke).toHaveBeenCalledWith(
      record,
      { source: 'webhook', payload: { hello: 'world' } },
      expect.objectContaining({ release: expect.any(Function) }),
    );
  });

  it('POST /webhooks/agents/:token returns 404 for unknown token', async () => {
    repository.findByWebhookToken.mockResolvedValue(null);

    await request(app.getHttpServer())
      .post('/webhooks/agents/unknown')
      .send({})
      .expect(404);
  });
  describe('account isolation (spec 016)', () => {
    const idA = '11111111-1111-4111-8111-111111111111';
    const runId = '22222222-2222-4222-8222-222222222222';
    const foreign = () =>
      makeRecord({ ownerId: OTHER_OWNER, status: 'active' });

    it('GET /agents lists only the agents of the authenticated account', async () => {
      repository.findAllByOwner.mockResolvedValue([makeRecord()]);
      const response = await request(app.getHttpServer())
        .get('/agents')
        .expect(200);
      expect(response.body).toHaveLength(1);
      expect(repository.findAllByOwner).toHaveBeenCalledWith(OWNER);
      const other = await request(app.getHttpServer())
        .get('/agents')
        .set('x-test-account', 'other')
        .expect(200);
      expect(other.body).toHaveLength(1);
      expect(repository.findAllByOwner).toHaveBeenLastCalledWith(OTHER_OWNER);
    });

    it('POST /agents creates the agent owned by the authenticated account', async () => {
      repository.create.mockResolvedValue(makeRecord());
      await request(app.getHttpServer())
        .post('/agents')
        .send({ name: 'A', instructions: 'i' })
        .expect(201);
      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({ ownerId: OWNER }),
      );
    });

    it('answers 404 for every route on an agent of another account', async () => {
      repository.findById.mockResolvedValue(foreign());
      const http = () => request(app.getHttpServer());
      await http().get(`/agents/${idA}`).expect(404);
      await http().patch(`/agents/${idA}`).send({ name: 'Hijack' }).expect(404);
      await http().delete(`/agents/${idA}`).expect(404);
      await http().post(`/agents/${idA}/run`).send({ input: 'x' }).expect(404);
      await http().get(`/agents/${idA}/runs`).expect(404);
      await http().post(`/agents/${idA}/runs/${runId}/approve`).expect(404);
      await http().post(`/agents/${idA}/runs/${runId}/reject`).expect(404);

      expect(repository.update).not.toHaveBeenCalled();
      expect(repository.delete).not.toHaveBeenCalled();
      expect(runtimeService.run).not.toHaveBeenCalled();
      expect(runtimeService.approve).not.toHaveBeenCalled();
      expect(runtimeService.reject).not.toHaveBeenCalled();
      expect(runsRepository.findByAgent).not.toHaveBeenCalled();
      expect(securityLog.event).toHaveBeenCalledWith('cross_account_access', {
        accountId: OWNER,
      });
    });

    it('the owner of that agent can still reach it', async () => {
      repository.findById.mockResolvedValue(foreign());
      await request(app.getHttpServer())
        .get(`/agents/${idA}`)
        .set('x-test-account', 'other')
        .expect(200);
    });

    it('the webhook needs no account and runs the agent as it is stored', async () => {
      const record = makeRecord({
        ownerId: OTHER_OWNER,
        trigger: { webhook: { enabled: true, token: 'secret-token' } },
      });
      repository.findByWebhookToken.mockResolvedValue(record);
      await request(app.getHttpServer())
        .post('/webhooks/agents/secret-token')
        .send({})
        .expect(202);
      expect(runtimeService.invoke).toHaveBeenCalledWith(
        record,
        expect.objectContaining({ source: 'webhook' }),
        expect.anything(),
      );
    });
  });

  describe('run limits (spec 017)', () => {
    const run = '/agents/11111111-1111-4111-8111-111111111111/run';
    const active = () => makeRecord({ status: 'active' });

    it('answers 400 and never runs when the input or the input plus history is too long (CA1)', async () => {
      repository.findById.mockResolvedValue(active());
      const tooLong = await request(app.getHttpServer())
        .post(run)
        .send({ input: 'x'.repeat(20_001) })
        .expect(400);
      expect(tooLong.body.errors).toEqual([
        expect.objectContaining({ path: 'input' }),
      ]);
      const turn = { role: 'user', content: 'y'.repeat(20_000) };
      const aggregate = await request(app.getHttpServer())
        .post(run)
        .send({ input: 'z'.repeat(20_000), history: [turn, turn, turn] })
        .expect(400);
      expect(aggregate.body.errors).toEqual([
        expect.objectContaining({ path: 'history' }),
      ]);
      expect(runtimeService.run).not.toHaveBeenCalled();
    });

    it('keeps the current behavior inside the limits, exactly at them (CA1)', async () => {
      repository.findById.mockResolvedValue(active());
      runtimeService.run.mockResolvedValue('done');
      const turn = { role: 'user', content: 'y'.repeat(20_000) };
      await request(app.getHttpServer())
        .post(run)
        .send({ input: 'z'.repeat(20_000), history: [turn, turn] })
        .expect(200);
    });

    it('answers 413 to a webhook payload over the limit without running (CA1)', async () => {
      repository.findByWebhookToken.mockResolvedValue(
        makeRecord({
          trigger: { webhook: { enabled: true, token: 'secret-token' } },
        }),
      );
      await request(app.getHttpServer())
        .post('/webhooks/agents/secret-token')
        .send({ text: 'x'.repeat(20_001) })
        .expect(413);
      expect(runtimeService.invoke).not.toHaveBeenCalled();
    });

    it('answers 429 to the 6th simultaneous manual run and frees the slot afterwards (CA5)', async () => {
      repository.findById.mockResolvedValue(active());
      const release: (() => void)[] = [];
      runtimeService.run.mockImplementation(
        () =>
          new Promise<string>((resolve) => release.push(() => resolve('ok'))),
      );
      const http = app.getHttpServer();
      const inFlight = Array.from({ length: 5 }, () =>
        request(http)
          .post(run)
          .send({ input: 'hi' })
          .then((r) => r),
      );
      await vi.waitFor(() => expect(release).toHaveLength(5));
      const refused = await request(http).post(run).send({ input: 'hi' });
      expect(refused.status).toBe(429);
      expect(refused.body.message).toBe(
        'Too many runs. Try again in a moment.',
      );
      expect(securityLog.event).toHaveBeenCalledWith('run_limit_exceeded', {
        accountId: OWNER,
        reason: 'concurrent_runs:manual',
      });
      release.forEach((done) => done());
      await Promise.all(inFlight);
    });

    it('does not count a run waiting for approval as running (CA5)', async () => {
      repository.findById.mockResolvedValue(
        makeRecord({ status: 'active', requiresApproval: true }),
      );
      runtimeService.run.mockResolvedValue({
        pending: true,
        runId: '22222222-2222-4222-8222-222222222222',
        plan: '1. Do it',
      });
      for (let i = 0; i < 6; i += 1) {
        await request(app.getHttpServer())
          .post(run)
          .send({ input: 'hi' })
          .expect(202);
      }
    });

    it('answers 429 from the 31st run started in a minute (CA5)', async () => {
      repository.findById.mockResolvedValue(active());
      runtimeService.run.mockResolvedValue('ok');
      for (let i = 0; i < 30; i += 1) {
        await request(app.getHttpServer())
          .post(run)
          .send({ input: 'hi' })
          .expect(200);
      }
      await request(app.getHttpServer())
        .post(run)
        .send({ input: 'hi' })
        .expect(429);
    });

    it('answers 429 to the 11th webhook call of one agent in a minute, without running it (CA5)', async () => {
      const record = makeRecord({
        trigger: { webhook: { enabled: true, token: 'secret-token' } },
      });
      repository.findByWebhookToken.mockResolvedValue(record);
      for (let i = 0; i < 10; i += 1) {
        await request(app.getHttpServer())
          .post('/webhooks/agents/secret-token')
          .send({})
          .expect(202);
      }
      await request(app.getHttpServer())
        .post('/webhooks/agents/secret-token')
        .send({})
        .expect(429);
      expect(runtimeService.invoke).toHaveBeenCalledTimes(10);
      expect(securityLog.event).toHaveBeenCalledWith('run_limit_exceeded', {
        accountId: OWNER,
        reason: 'webhook_calls_per_minute:webhook',
      });
    });

    it('answers 429 to an approval over the simultaneity limit before claiming the run (CA5)', async () => {
      repository.findById.mockResolvedValue(active());
      const release: (() => void)[] = [];
      runtimeService.run.mockImplementation(
        () =>
          new Promise<string>((resolve) => release.push(() => resolve('ok'))),
      );
      const http = app.getHttpServer();
      const inFlight = Array.from({ length: 5 }, () =>
        request(http)
          .post(run)
          .send({ input: 'hi' })
          .then((r) => r),
      );
      await vi.waitFor(() => expect(release).toHaveLength(5));
      await request(http)
        .post(
          `${run.replace('/run', '')}/runs/22222222-2222-4222-8222-222222222222/approve`,
        )
        .expect(429);
      expect(runtimeService.approve).not.toHaveBeenCalled();
      release.forEach((done) => done());
      await Promise.all(inFlight);
    });
  });
});
