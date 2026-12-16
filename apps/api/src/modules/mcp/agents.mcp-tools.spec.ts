import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { AgentResponse } from '../agents/agent.types.js';
import { describeError, toMcpAgent } from './agents.mcp-tools.js';
import { readMcpConfig } from './mcp.config.js';

const agent: AgentResponse = {
  id: '1',
  name: 'A',
  description: null,
  instructions: 'x',
  trigger: {
    webhook: { enabled: true, token: 'secret-token' },
    cron: { enabled: true, expression: '* * * * *' },
  },
  model: 'm',
  temperature: 1,
  status: 'draft',
  tools: [],
  executionMode: 'single_shot',
  maxIterations: 5,
  requiresApproval: false,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('toMcpAgent', () => {
  it('drops the webhook token and keeps the rest', () => {
    const result = toMcpAgent(agent);
    expect(JSON.stringify(result)).not.toContain('secret-token');
    expect(result.trigger?.webhook).toEqual({ enabled: true });
    expect(result.trigger?.cron).toEqual(agent.trigger?.cron);
    expect(agent.trigger?.webhook?.token).toBe('secret-token');
  });

  it('leaves agents without webhook untouched', () => {
    expect(toMcpAgent({ ...agent, trigger: null })).toMatchObject({
      trigger: null,
    });
  });
});

describe('describeError', () => {
  it('lists the invalid fields', () => {
    const text = describeError(
      new BadRequestException({
        message: 'Invalid agent payload',
        errors: [{ path: 'name', message: 'Too small' }],
      }),
    );
    expect(text).toContain('Invalid agent payload');
    expect(text).toContain('- name: Too small');
  });

  it('keeps conflict and not found messages', () => {
    expect(
      describeError(new ConflictException('Agent name already exists')),
    ).toBe('Agent name already exists');
    expect(describeError(new NotFoundException('Agent not found'))).toBe(
      'Agent not found',
    );
  });

  it('hides unknown errors', () => {
    const text = describeError(
      new Error('SELECT * FROM agents at /srv/app.ts:1'),
    );
    expect(text).not.toContain('SELECT');
    expect(text).not.toContain('/srv');
  });
});

describe('readMcpConfig', () => {
  it('is disabled when the account is not set', () => {
    expect(readMcpConfig({}).accountEmail).toBeNull();
    expect(readMcpConfig({ MCP_ACCOUNT_EMAIL: '  ' }).accountEmail).toBeNull();
  });

  it('normalizes the account email', () => {
    expect(readMcpConfig({ MCP_ACCOUNT_EMAIL: ' Me@Example.com ' })).toEqual({
      accountEmail: 'me@example.com',
    });
  });
});
