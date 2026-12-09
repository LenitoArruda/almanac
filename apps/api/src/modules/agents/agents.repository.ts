import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.constants.js';
import type { AgentRecord, AgentTrigger } from './agent.types.js';

type AgentRow = {
  id: string;
  name: string;
  description: string | null;
  instructions: string;
  trigger: AgentTrigger | null;
  webhook_token: string | null;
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
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

@Injectable()
export class AgentsRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async create(input: {
    id: string;
    name: string;
    description: string | null;
    instructions: string;
    trigger: AgentTrigger | null;
    webhookToken: string | null;
  }): Promise<AgentRecord> {
    const result = await this.pool.query<AgentRow>(
      `
        INSERT INTO agents (id, name, name_normalized, description, instructions, trigger, webhook_token)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id, name, description, instructions, trigger, webhook_token, created_at, updated_at
      `,
      [
        input.id,
        input.name,
        input.name.trim().toLowerCase(),
        input.description,
        input.instructions,
        input.trigger,
        input.webhookToken,
      ],
    );

    return mapRow(result.rows[0]);
  }

  async findAll(): Promise<AgentRecord[]> {
    const result = await this.pool.query<AgentRow>(
      `
        SELECT id, name, description, instructions, trigger, webhook_token, created_at, updated_at
        FROM agents
        ORDER BY created_at DESC
      `,
    );

    return result.rows.map(mapRow);
  }

  async findById(id: string): Promise<AgentRecord | null> {
    const result = await this.pool.query<AgentRow>(
      `
        SELECT id, name, description, instructions, trigger, webhook_token, created_at, updated_at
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
        SELECT id, name, description, instructions, trigger, webhook_token, created_at, updated_at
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
            updated_at = NOW()
        WHERE id = $1
        RETURNING id, name, description, instructions, trigger, webhook_token, created_at, updated_at
      `,
      [
        id,
        input.name,
        input.name.trim().toLowerCase(),
        input.description,
        input.instructions,
        input.trigger,
        input.webhookToken,
      ],
    );

    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }

  async delete(id: string): Promise<AgentRecord | null> {
    const result = await this.pool.query<AgentRow>(
      `
        DELETE FROM agents
        WHERE id = $1
        RETURNING id, name, description, instructions, trigger, webhook_token, created_at, updated_at
      `,
      [id],
    );

    return result.rows[0] ? mapRow(result.rows[0]) : null;
  }
}
