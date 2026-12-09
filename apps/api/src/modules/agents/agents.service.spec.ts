import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AgentsService } from './agents.service.js';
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

describe('AgentsService', () => {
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
  let service: AgentsService;

  beforeEach(() => {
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
    service = new AgentsService(repository as never, triggerService as never);
  });

  it('creates an agent and syncs triggers', async () => {
    const record = makeRecord({
      trigger: { webhook: { enabled: true, token: 'token-1' } },
    });
    repository.create.mockResolvedValue(record);

    const result = await service.create({
      name: '  My Agent  ',
      instructions: 'You are helpful',
      trigger: { webhook: { enabled: true } },
    });

    expect(repository.create).toHaveBeenCalledOnce();
    expect(repository.create.mock.calls[0][0]).toMatchObject({
      name: 'My Agent',
      instructions: 'You are helpful',
      webhookToken: expect.any(String),
    });
    expect(triggerService.syncAgentTriggers).toHaveBeenCalledWith(record);
    expect(result.id).toBe(record.id);
    expect(result.createdAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('throws conflict when name already exists', async () => {
    repository.create.mockRejectedValue({ code: '23505' });

    await expect(
      service.create({ name: 'My Agent', instructions: 'hi' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('throws bad request for invalid payload', async () => {
    await expect(service.create({ name: '' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('throws bad request for invalid cron expression', async () => {
    await expect(
      service.create({
        name: 'Agent',
        instructions: 'hi',
        trigger: { cron: { enabled: true, expression: 'not-a-cron' } },
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns not found for unknown id', async () => {
    repository.findById.mockResolvedValue(null);

    await expect(
      service.findOne('11111111-1111-4111-8111-111111111111'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('removes agent and unregisters triggers', async () => {
    repository.delete.mockResolvedValue(makeRecord());

    await service.remove('11111111-1111-4111-8111-111111111111');

    expect(triggerService.removeAgentTriggers).toHaveBeenCalledWith(
      '11111111-1111-4111-8111-111111111111',
    );
  });

  it('updates agent and reconciles trigger', async () => {
    const existing = makeRecord({
      trigger: { webhook: { enabled: true, token: 'old-token' } },
    });
    const updated = makeRecord({ name: 'Updated', trigger: null });
    repository.findById.mockResolvedValue(existing);
    repository.update.mockResolvedValue(updated);

    const result = await service.update(existing.id, {
      name: 'Updated',
      trigger: null,
    });

    expect(repository.update).toHaveBeenCalledWith(
      existing.id,
      expect.objectContaining({
        name: 'Updated',
        trigger: null,
        webhookToken: null,
      }),
    );
    expect(triggerService.syncAgentTriggers).toHaveBeenCalledWith(updated);
    expect(result.name).toBe('Updated');
  });
});
