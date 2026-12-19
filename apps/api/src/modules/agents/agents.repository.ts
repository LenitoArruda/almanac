import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.constants.js';
import type {
  AgentRecord,
  AgentStatus,
  AgentTrigger,
  ExecutionMode,
} from './agent.types.js';

type AgentRow = {
  id: string;
  name: string;
  description: string | null;
  instructions: string;
  trigger: AgentTrigger | null;
  webhook_token: string | null;
  model: string;
  temperature: number;
  status: AgentStatus;
  tools: string[];
  execution_mode: ExecutionMode;
  max_iterations: number;
  requires_approval: boolean;
  owner_id: string | null;
  created_at: Date;
  updated_at: Date;
};

function mapRow(row: AgentRow): AgentRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    instructions: row.instructions,
    trigger: row.trigger,
    model: row.model,
    temperature: row.temperature,
    status: row.status,
    tools: row.tools,
    executionMode: row.execution_mode,
    maxIterations: row.max_iterations,
    requiresApproval: row.requires_approval,
    ownerId: row.owner_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

@Injectable()
export class AgentsRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async create(input: {
    id: string;
    ownerId: string;
    name: string;
    description: string | null;
    instructions: string;
    trigger: AgentTrigger | null;
    webhookToken: string | null;
    model: string;
    temperature: number;
    status: AgentStatus;
    tools: string[];
    executionMode: ExecutionMode;
    maxIterations: number;
    requiresApproval: boolean;
  }): Promise<AgentRecord> {
    const result = await this.pool.query<AgentRow>(
      `
        INSERT INTO agents (id, name, name_normalized, description, instructions, trigger, webhook_token, model, temperature, status, tools, execution_mode, max_iterations, requires_approval, owner_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12, $13, $14, $15)
        RETURNING id, name, description, instructions, trigger, webhook_token, model, temperature, status, tools, execution_mode, max_iterations, requires_approval, owner_id, created_at, updated_at
      `,
      [
        input.id,
        input.name,
        input.name.trim().toLowerCase(),
        input.description,
        input.instructions,
        input.trigger,
        input.webhookToken,
        input.model,
        input.temperature,
        input.status,
        JSON.stringify(input.tools),
        input.executionMode,
        input.maxIterations,
        input.requiresApproval,
        input.ownerId,
      ],
    );

    return mapRow(result.rows[0]);
  }

  /** Agents of one account. */
  async findAllByOwner(ownerId: string): Promise<AgentRecord[]> {
    const result = await this.pool.query<AgentRow>(
      `
        SELECT id, name, description, instructions, trigger, webhook_token, model, temperature, status, tools, execution_mode, max_iterations, requires_approval, owner_id, created_at, updated_at
        FROM agents
        WHERE owner_id = $1
        ORDER BY created_at DESC
      `,
      [ownerId],
    );

    return result.rows.map(mapRow);
  }

  /** Every agent of every account: only for registering cron triggers at startup. */
  async findAll(): Promise<AgentRecord[]> {
    const result = await this.pool.query<AgentRow>(
      `
        SELECT id, name, description, instructions, trigger, webhook_token, model, temperature, status, tools, execution_mode, max_iterations, requires_approval, owner_id, created_at, updated_at
        FROM agents
        ORDER BY created_at DESC
      `,
    );

    return result.rows.map(mapRow);
  }

  async findById(id: string): Promise<AgentRecord | null> {
    const result = await this.pool.query<AgentRow>(
      `
        SELECT id, name, description, instructions, trigger, webhook_token, model, temperature, status, tools, execution_mode, max_iterations, requires_approval, owner_id, created_at, updated_at
        FROM agents
        WHERE id = $1
      `,
      [id],
    );

    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async findByWebhookToken(token: string): Promise<AgentRecord | null> {
    const result = await this.pool.query<AgentRow>(
      `
        SELECT id, name, description, instructions, trigger, webhook_token, model, temperature, status, tools, execution_mode, max_iterations, requires_approval, owner_id, created_at, updated_at
        FROM agents
        WHERE webhook_token = $1
      `,
      [token],
    );

    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async update(
    id: string,
    input: {
      name: string;
      description: string | null;
      instructions: string;
      trigger: AgentTrigger | null;
      webhookToken: string | null;
      model: string;
      temperature: number;
      status: AgentStatus;
      tools: string[];
      executionMode: ExecutionMode;
      maxIterations: number;
      requiresApproval: boolean;
    },
  ): Promise<AgentRecord | null> {
    const result = await this.pool.query<AgentRow>(
      `
        UPDATE agents
        SET name = $2,
            name_normalized = $3,
            description = $4,
            instructions = $5,
            trigger = $6,
            webhook_token = $7,
            model = $8,
            temperature = $9,
            status = $10,
            tools = $11::jsonb,
            execution_mode = $12,
            max_iterations = $13,
            requires_approval = $14,
            updated_at = NOW()
        WHERE id = $1
        RETURNING id, name, description, instructions, trigger, webhook_token, model, temperature, status, tools, execution_mode, max_iterations, requires_approval, owner_id, created_at, updated_at
      `,
      [
        id,
        input.name,
        input.name.trim().toLowerCase(),
        input.description,
        input.instructions,
        input.trigger,
        input.webhookToken,
        input.model,
        input.temperature,
        input.status,
        JSON.stringify(input.tools),
        input.executionMode,
        input.maxIterations,
        input.requiresApproval,
      ],
    );

    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async delete(id: string): Promise<AgentRecord | null> {
    const result = await this.pool.query<AgentRow>(
      `
        DELETE FROM agents
        WHERE id = $1
        RETURNING id, name, description, instructions, trigger, webhook_token, model, temperature, status, tools, execution_mode, max_iterations, requires_approval, owner_id, created_at, updated_at
      `,
      [id],
    );

    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }
}
