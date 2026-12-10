import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.constants.js';

export type AgentRunSource = 'manual' | 'webhook' | 'cron';
export type AgentRunStatus = 'succeeded' | 'failed';

export type AgentRunResponse = {
  id: string;
  agentId: string;
  source: AgentRunSource;
  status: AgentRunStatus;
  input: string;
  output: string | null;
  error: string | null;
  durationMs: number;
  createdAt: string;
};

type RunRow = {
  id: string;
  agent_id: string;
  source: AgentRunSource;
  status: AgentRunStatus;
  input: string;
  output: string | null;
  error: string | null;
  duration_ms: number;
  created_at: Date;
};

export type NewAgentRun = {
  agentId: string;
  source: AgentRunSource;
  status: AgentRunStatus;
  input: string;
  output?: string | null;
  error?: string | null;
  durationMs: number;
};

@Injectable()
export class AgentRunsRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async create(run: NewAgentRun): Promise<void> {
    await this.pool.query(
      `
        INSERT INTO agent_runs (id, agent_id, source, status, input, output, error, duration_ms)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      `,
      [
        randomUUID(),
        run.agentId,
        run.source,
        run.status,
        run.input,
        run.output ?? null,
        run.error ?? null,
        run.durationMs,
      ],
    );
  }

  async findByAgent(agentId: string, limit = 50): Promise<AgentRunResponse[]> {
    const result = await this.pool.query<RunRow>(
      `
        SELECT id, agent_id, source, status, input, output, error, duration_ms, created_at
        FROM agent_runs
        WHERE agent_id = $1
        ORDER BY created_at DESC
        LIMIT $2
      `,
      [agentId, limit],
    );

    return result.rows.map((row) => ({
      id: row.id,
      agentId: row.agent_id,
      source: row.source,
      status: row.status,
      input: row.input,
      output: row.output,
      error: row.error,
      durationMs: row.duration_ms,
      createdAt: row.created_at.toISOString(),
    }));
  }
}
