import { INestApplication, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentMemoryController } from './agent-memory.controller.js';
import { AgentMemoryService } from './agent-memory.service.js';
import { AgentsService } from './agents.service.js';

const ID = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = { id: 'acc-1', email: 'a@b.co', ragNamespace: '' };

describe('GET /agents/:id/memory (spec 012, CA20)', () => {
  let app: INestApplication<App>;
  const agents = { findOne: vi.fn() };
  const memory = { list: vi.fn() };

  beforeEach(async () => {
    agents.findOne.mockReset().mockResolvedValue({ id: ID });
    memory.list.mockReset();
    const moduleRef = await Test.createTestingModule({
      controllers: [AgentMemoryController],
      providers: [
        { provide: AgentsService, useValue: agents },
        { provide: AgentMemoryService, useValue: memory },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    // The global guard is not part of this module: it sets the account for the controller.
    app.use(
      (req: { account?: typeof ACCOUNT }, _res: unknown, next: () => void) => {
        req.account = ACCOUNT;
        next();
      },
    );
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('lists the facts with key, value and update date', async () => {
    const facts = [
      { key: 'color', value: 'blue', updatedAt: '2026-12-14T10:00:00.000Z' },
      { key: 'city', value: 'Recife', updatedAt: '2026-12-13T10:00:00.000Z' },
    ];
    memory.list.mockResolvedValue(facts);
    const response = await request(app.getHttpServer())
      .get(`/agents/${ID}/memory`)
      .expect(200);
    expect(response.body).toEqual(facts);
    expect(memory.list).toHaveBeenCalledWith(ID);
    // Ownership is checked for the signed-in account before memory is read (spec 016).
    expect(agents.findOne).toHaveBeenCalledWith(ACCOUNT.id, ID);
  });

  it('returns an empty list when the agent remembers nothing', async () => {
    memory.list.mockResolvedValue([]);
    const response = await request(app.getHttpServer())
      .get(`/agents/${ID}/memory`)
      .expect(200);
    expect(response.body).toEqual([]);
  });

  it('returns 404 for an unknown agent without reading memory', async () => {
    agents.findOne.mockRejectedValue(new NotFoundException('Agent not found'));
    await request(app.getHttpServer()).get(`/agents/${ID}/memory`).expect(404);
    expect(memory.list).not.toHaveBeenCalled();
  });
});
