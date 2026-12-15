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
import type { AgentRecord } from './agent.types.js';

function makeRecord(overrides: Partial<AgentRecord> = {}): AgentRecord {
  return {
    id: '11111111-1111-4111-8111-111111111111',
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
    findAll: ReturnType<typeof vi.fn>;
    findById: ReturnType<typeof vi.fn>;
    findByWebhookToken: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  let triggerService: {
    syncAgentTriggers: ReturnType<typeof vi.fn>;
    removeAgentTriggers: ReturnType<typeof vi.fn>;
  };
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
      findAll: vi.fn(),
      findById: vi.fn(),
      findByWebhookToken: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };
    triggerService = {
      syncAgentTriggers: vi.fn(),
      removeAgentTriggers: vi.fn(),
    };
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
      ],
    }).compile();

    app = moduleRef.createNestApplication();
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
    expect(runtimeService.invoke).toHaveBeenCalledWith(record, {
      source: 'webhook',
      payload: { hello: 'world' },
    });
  });

  it('POST /webhooks/agents/:token returns 404 for unknown token', async () => {
    repository.findByWebhookToken.mockResolvedValue(null);

    await request(app.getHttpServer())
      .post('/webhooks/agents/unknown')
      .send({})
      .expect(404);
  });
});
