import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.constants.js';
import type { RunState, RunTransition } from './agent-loop.js';

export type AgentRunSource = 'manual' | 'webhook' | 'cron' | 'agent';
export type AgentRunStatus = 'running' | 'succeeded' | 'failed';

export type AgentRunResponse = {
  id: string;
  agentId: string;
  source: AgentRunSource;
  status: AgentRunStatus;
  input: string;
  output: string | null;
  error: string | null;
  durationMs: number;
  originAgentId: string | null;
  originAgentName: string | null;
  conversationId: string | null;
  createdAt: string;
  objective: string | null;
  state: RunState | null;
  iterations: number | null;
  transitions: RunTransition[];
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
  origin_agent_id: string | null;
  origin_agent_name: string | null;
  conversation_id: string | null;
  created_at: Date;
  objective: string | null;
  state: RunState | null;
  iterations: number | null;
  transitions: RunTransition[] | null;
};

export type NewAgentRun = {
  agentId: string;
  source: AgentRunSource;
  input: string;
  originAgentId?: string | null;
  conversationId?: string | null;
};

export type AgentRunProgress = {
  state: RunState;
  iterations: number;
  transitions: RunTransition[];
};

export type AgentRunFinish = AgentRunProgress & {
  status: 'succeeded' | 'failed';
  output?: string | null;
  error?: string | null;
  durationMs: number;
};

@Injectable()
export class AgentRunsRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /** Creates the run in `running` status; the input is also the objective. */
  async start(run: NewAgentRun): Promise<string> {
    const id = randomUUID();
    await this.pool.query(
      `
        INSERT INTO agent_runs (id, agent_id, source, status, input, objective, duration_ms, origin_agent_id, conversation_id)
        VALUES ($1, $2, $3, 'running', $4, $4, 0, $5, $6)
      `,
      [
        id,
        run.agentId,
        run.source,
        run.input,
        run.originAgentId ?? null,
        run.conversationId ?? null,
      ],
    );
    return id;
  }

  async progress(id: string, progress: AgentRunProgress): Promise<void> {
    await this.pool.query(
      `
        UPDATE agent_runs
        SET state = $2, iterations = $3, transitions = $4::jsonb
        WHERE id = $1
      `,
      [
        id,
        progress.state,
        progress.iterations,
        JSON.stringify(progress.transitions),
      ],
    );
  }

  async finish(id: string, run: AgentRunFinish): Promise<void> {
    await this.pool.query(
      `
        UPDATE agent_runs
        SET status = $2, state = $3, iterations = $4, transitions = $5::jsonb,
            output = $6, error = $7, duration_ms = $8
        WHERE id = $1
      `,
      [
        id,
        run.status,
        run.state,
        run.iterations,
        JSON.stringify(run.transitions),
        run.output ?? null,
        run.error ?? null,
        run.durationMs,
      ],
    );
  }

  async findByAgent(agentId: string, limit = 50): Promise<AgentRunResponse[]> {
    const result = await this.pool.query<RunRow>(
      `
        SELECT r.id, r.agent_id, r.source, r.status, r.input, r.output, r.error, r.duration_ms,
               r.created_at, r.objective, r.state, r.iterations, r.transitions,
               r.origin_agent_id, o.name AS origin_agent_name, r.conversation_id
        FROM agent_runs r
        LEFT JOIN agents o ON o.id = r.origin_agent_id
        WHERE r.agent_id = $1
        ORDER BY r.created_at DESC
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
      originAgentId: row.origin_agent_id,
      originAgentName: row.origin_agent_name,
      conversationId: row.conversation_id,
      createdAt: row.created_at.toISOString(),
      objective: row.objective,
      state: row.state,
      iterations: row.iterations,
      transitions: row.transitions ?? [],
    }));
  }
}
