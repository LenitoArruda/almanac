import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { AgentsController } from './agents.controller.js';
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
  let runtimeService: { invoke: ReturnType<typeof vi.fn> };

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
    runtimeService = { invoke: vi.fn().mockResolvedValue(undefined) };

    const moduleRef = await Test.createTestingModule({
      controllers: [AgentsController, AgentWebhooksController],
      providers: [
        AgentsService,
        { provide: AgentsRepository, useValue: repository },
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
