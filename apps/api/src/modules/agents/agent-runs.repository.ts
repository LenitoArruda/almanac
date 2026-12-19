import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.constants.js';
import type { RunState, RunTransition } from './agent-loop.js';
import type { ConversationTurn } from './agent.types.js';
import type { GuardrailCategory, GuardrailStage } from './guardrails.js';

export type AgentRunSource = 'manual' | 'webhook' | 'cron' | 'agent' | 'chat';
export type AgentRunStatus =
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'awaiting_approval'
  | 'rejected'
  | 'blocked';
export type ApprovalDecision = 'approved' | 'rejected';

/** Tokens a run consumed and whether a generation was cut by the output limit (spec 017). */
export type RunUsage = {
  inputTokens: number;
  outputTokens: number;
  /** At least one call had no provider count and was estimated. */
  tokensEstimated: boolean;
  outputTruncated: boolean;
};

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
  plan: string | null;
  approvalDecision: ApprovalDecision | null;
  decidedAt: string | null;
  rejectionReason: string | null;
  /** Null for runs from before spec 017. */
  inputTokens: number | null;
  outputTokens: number | null;
  tokensEstimated: boolean | null;
  outputTruncated: boolean | null;
  /** Set only for runs a guardrail blocked (spec 018): where, and why. Never the content. */
  blockedStage: GuardrailStage | null;
  blockedCategory: GuardrailCategory | null;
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
  plan: string | null;
  approval_decision: ApprovalDecision | null;
  decided_at: Date | null;
  rejection_reason: string | null;
  input_tokens: number | null;
  output_tokens: number | null;
  tokens_estimated: boolean | null;
  output_truncated: boolean | null;
  blocked_stage: GuardrailStage | null;
  blocked_category: GuardrailCategory | null;
};

/** A run waiting for (or being resumed after) a human decision (spec 015). */
export type PendingRun = {
  id: string;
  agentId: string;
  source: AgentRunSource;
  status: AgentRunStatus;
  input: string;
  plan: string | null;
  transitions: RunTransition[];
  conversation: ConversationTurn[];
  conversationId: string | null;
  originAgentId: string | null;
  originDepth: number | null;
  /** What the planning phase already consumed; null when nothing was recorded. */
  usage: RunUsage | null;
};

export type NewAgentRun = {
  agentId: string;
  source: AgentRunSource;
  input: string;
  originAgentId?: string | null;
  conversationId?: string | null;
  /** Needed to execute the run after approval (spec 015). */
  conversation?: ConversationTurn[];
  originDepth?: number | null;
  /** Starts in `planning` instead of the loop (spec 015). */
  planning?: boolean;
};

export type AgentRunProgress = {
  state: RunState;
  iterations: number;
  transitions: RunTransition[];
};

export type AgentRunFinish = AgentRunProgress & {
  status: 'succeeded' | 'failed' | 'blocked';
  output?: string | null;
  error?: string | null;
  durationMs: number;
  usage?: RunUsage;
  /** Required with status `blocked` (spec 018). */
  block?: { stage: GuardrailStage; category: GuardrailCategory };
};

/** SQL parameters for the usage columns; all null (keep the stored value) without usage. */
function usageParams(
  usage: RunUsage | undefined,
): [number | null, number | null, boolean | null, boolean | null] {
  return usage
    ? [
        usage.inputTokens,
        usage.outputTokens,
        usage.tokensEstimated,
        usage.outputTruncated,
      ]
    : [null, null, null, null];
}

/** A run as the live view needs it (spec 026): the current step, never the content. */
export type LiveRunRow = {
  id: string;
  agentId: string;
  source: AgentRunSource;
  status: AgentRunStatus;
  state: RunState | null;
  iterations: number | null;
  originAgentId: string | null;
  createdAt: string;
  lastTransition: RunTransition | null;
  approvalDecision: ApprovalDecision | null;
  blockedStage: GuardrailStage | null;
  blockedCategory: GuardrailCategory | null;
};

/** A `running` run older than this is taken as lost (API restart) and not shown as active. */
export const LIVE_RUNNING_MAX_AGE_HOURS = 1;

@Injectable()
export class AgentRunsRepository {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  /** Creates the run in `running` status; the input is also the objective. */
  async start(run: NewAgentRun): Promise<string> {
    const id = randomUUID();
    await this.pool.query(
      `
        INSERT INTO agent_runs (id, agent_id, source, status, input, objective, duration_ms, origin_agent_id, conversation_id, conversation_history, origin_depth)
        VALUES ($1, $2, $3, 'running', $4, $4, 0, $5, $6, $7::jsonb, $8)
      `,
      [
        id,
        run.agentId,
        run.source,
        run.input,
        run.originAgentId ?? null,
        run.conversationId ?? null,
        run.conversation && run.conversation.length > 0
          ? JSON.stringify(run.conversation)
          : null,
        run.originDepth ?? null,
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
            output = $6, error = $7, duration_ms = $8,
            input_tokens = COALESCE($9, input_tokens),
            output_tokens = COALESCE($10, output_tokens),
            tokens_estimated = COALESCE($11, tokens_estimated),
            output_truncated = COALESCE($12, output_truncated),
            blocked_stage = COALESCE($13, blocked_stage),
            blocked_category = COALESCE($14, blocked_category)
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
        ...usageParams(run.usage),
        run.block?.stage ?? null,
        run.block?.category ?? null,
      ],
    );
  }

  /** Parks a planned run: plan stored, status `awaiting_approval` (spec 015). */
  async awaitApproval(
    id: string,
    data: {
      plan: string;
      transitions: RunTransition[];
      durationMs: number;
      usage?: RunUsage;
    },
  ): Promise<void> {
    await this.pool.query(
      `
        UPDATE agent_runs
        SET status = 'awaiting_approval', state = 'awaiting_approval', iterations = 0,
            plan = $2, transitions = $3::jsonb, duration_ms = $4,
            input_tokens = COALESCE($5, input_tokens),
            output_tokens = COALESCE($6, output_tokens),
            tokens_estimated = COALESCE($7, tokens_estimated),
            output_truncated = COALESCE($8, output_truncated)
        WHERE id = $1
      `,
      [
        id,
        data.plan,
        JSON.stringify(data.transitions),
        data.durationMs,
        ...usageParams(data.usage),
      ],
    );
  }

  async findPending(id: string): Promise<PendingRun | null> {
    const result = await this.pool.query<
      RunRow & {
        conversation_history: ConversationTurn[] | null;
        origin_depth: number | null;
      }
    >(
      `
        SELECT id, agent_id, source, status, input, plan, transitions, conversation_history,
               conversation_id, origin_agent_id, origin_depth,
               input_tokens, output_tokens, tokens_estimated, output_truncated
        FROM agent_runs
        WHERE id = $1
      `,
      [id],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      agentId: row.agent_id,
      source: row.source,
      status: row.status,
      input: row.input,
      plan: row.plan,
      transitions: row.transitions ?? [],
      conversation: row.conversation_history ?? [],
      conversationId: row.conversation_id,
      originAgentId: row.origin_agent_id,
      originDepth: row.origin_depth,
      usage:
        row.input_tokens === null || row.output_tokens === null
          ? null
          : {
              inputTokens: row.input_tokens,
              outputTokens: row.output_tokens,
              tokensEstimated: row.tokens_estimated ?? false,
              outputTruncated: row.output_truncated ?? false,
            },
    };
  }

  /**
   * Atomically takes a pending run for execution. Returns false when it is no
   * longer `awaiting_approval`, so two approvals never run it twice.
   */
  async claimApproval(id: string, decidedBy: string): Promise<boolean> {
    const result = await this.pool.query(
      `
        UPDATE agent_runs
        SET status = 'running', approval_decision = 'approved', decided_at = NOW(),
            decided_by = $2
        WHERE id = $1 AND status = 'awaiting_approval'
      `,
      [id, decidedBy],
    );
    return (result.rowCount ?? 0) > 0;
  }

  /** Atomically rejects a pending run; false when it is no longer pending. */
  async reject(
    id: string,
    reason: string | null,
    transition: RunTransition,
    decidedBy: string,
  ): Promise<boolean> {
    const result = await this.pool.query(
      `
        UPDATE agent_runs
        SET status = 'rejected', state = 'rejected', approval_decision = 'rejected',
            decided_at = NOW(), rejection_reason = $2,
            transitions = transitions || $3::jsonb,
            decided_by = $4
        WHERE id = $1 AND status = 'awaiting_approval'
      `,
      [id, reason, JSON.stringify([transition]), decidedBy],
    );
    return (result.rowCount ?? 0) > 0;
  }

  /**
   * Runs the live view shows (spec 026): those running or awaiting approval and
   * the most recent run of each agent, most recent first. Never reads the
   * input, output, plan or error of a run.
   */
  async findLiveRuns(agentIds: string[]): Promise<LiveRunRow[]> {
    if (agentIds.length === 0) return [];
    const result = await this.pool.query<{
      id: string;
      agent_id: string;
      source: AgentRunSource;
      status: AgentRunStatus;
      state: RunState | null;
      iterations: number | null;
      origin_agent_id: string | null;
      created_at: Date;
      last_transition: RunTransition | null;
      approval_decision: ApprovalDecision | null;
      blocked_stage: GuardrailStage | null;
      blocked_category: GuardrailCategory | null;
    }>(
      `
        SELECT r.id, r.agent_id, r.source, r.status, r.state, r.iterations,
               r.origin_agent_id, r.created_at, r.transitions -> -1 AS last_transition,
               r.approval_decision, r.blocked_stage, r.blocked_category
        FROM agent_runs r
        WHERE r.agent_id = ANY($1::uuid[])
          AND (
            r.status = 'awaiting_approval'
            OR (r.status = 'running' AND r.created_at > NOW() - make_interval(hours => $2))
            OR r.id IN (
              SELECT DISTINCT ON (agent_id) id
              FROM agent_runs
              WHERE agent_id = ANY($1::uuid[])
              ORDER BY agent_id, created_at DESC
            )
          )
        ORDER BY r.created_at DESC
      `,
      [agentIds, LIVE_RUNNING_MAX_AGE_HOURS],
    );
    return result.rows.map((row) => ({
      id: row.id,
      agentId: row.agent_id,
      source: row.source,
      status: row.status,
      state: row.state,
      iterations: row.iterations,
      originAgentId: row.origin_agent_id,
      createdAt: row.created_at.toISOString(),
      lastTransition: row.last_transition,
      approvalDecision: row.approval_decision,
      blockedStage: row.blocked_stage,
      blockedCategory: row.blocked_category,
    }));
  }

  async findByAgent(agentId: string, limit = 50): Promise<AgentRunResponse[]> {
    const result = await this.pool.query<RunRow>(
      `
        SELECT r.id, r.agent_id, r.source, r.status, r.input, r.output, r.error, r.duration_ms,
               r.created_at, r.objective, r.state, r.iterations, r.transitions,
               r.origin_agent_id, o.name AS origin_agent_name, r.conversation_id,
               r.plan, r.approval_decision, r.decided_at, r.rejection_reason,
               r.input_tokens, r.output_tokens, r.tokens_estimated, r.output_truncated,
               r.blocked_stage, r.blocked_category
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
      plan: row.plan,
      approvalDecision: row.approval_decision,
      decidedAt: row.decided_at ? row.decided_at.toISOString() : null,
      rejectionReason: row.rejection_reason,
      inputTokens: row.input_tokens,
      outputTokens: row.output_tokens,
      tokensEstimated: row.tokens_estimated,
      outputTruncated: row.output_truncated,
      blockedStage: row.blocked_stage,
      blockedCategory: row.blocked_category,
    }));
  }
}
