import { describe, expect, it, vi } from 'vitest';
import { AgentRunsRepository } from './agent-runs.repository.js';

function repositoryWith(rows: unknown[] = []) {
  const query = vi.fn().mockResolvedValue({ rows, rowCount: rows.length });
  return { repository: new AgentRunsRepository({ query } as never), query };
}

const usage = {
  inputTokens: 120,
  outputTokens: 30,
  tokensEstimated: true,
  outputTruncated: false,
};

describe('AgentRunsRepository usage columns (spec 017, CA4)', () => {
  it('stores the tokens when a run finishes', async () => {
    const { repository, query } = repositoryWith();
    await repository.finish('run-1', {
      status: 'succeeded',
      state: 'achieved',
      iterations: 1,
      transitions: [],
      output: 'ok',
      durationMs: 5,
      usage,
    });
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('input_tokens');
    expect(sql).toContain('output_truncated');
    expect(params.slice(8)).toEqual([120, 30, true, false]);
  });

  it('keeps the stored values (NULL parameters) when no usage is given', async () => {
    const { repository, query } = repositoryWith();
    await repository.finish('run-1', {
      status: 'failed',
      state: 'failed',
      iterations: 1,
      transitions: [],
      error: 'x',
      durationMs: 5,
    });
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('COALESCE($9, input_tokens)');
    expect(params.slice(8)).toEqual([null, null, null, null]);
  });

  it('stores the tokens of the planning phase when parking a run', async () => {
    const { repository, query } = repositoryWith();
    await repository.awaitApproval('run-1', {
      plan: '1. Do it',
      transitions: [],
      durationMs: 3,
      usage,
    });
    const [, params] = query.mock.calls[0] as [string, unknown[]];
    expect(params.slice(4)).toEqual([120, 30, true, false]);
  });

  it('returns the tokens of a pending run, or null when none were recorded', async () => {
    const base = {
      id: 'run-1',
      agent_id: 'a',
      source: 'manual',
      status: 'awaiting_approval',
      input: 'x',
      plan: 'p',
      transitions: null,
      conversation_history: null,
      conversation_id: null,
      origin_agent_id: null,
      origin_depth: null,
    };
    const withUsage = repositoryWith([
      {
        ...base,
        input_tokens: 120,
        output_tokens: 30,
        tokens_estimated: true,
        output_truncated: null,
      },
    ]);
    expect((await withUsage.repository.findPending('run-1'))?.usage).toEqual({
      inputTokens: 120,
      outputTokens: 30,
      tokensEstimated: true,
      outputTruncated: false,
    });
    const without = repositoryWith([
      {
        ...base,
        input_tokens: null,
        output_tokens: null,
        tokens_estimated: null,
        output_truncated: null,
      },
    ]);
    expect((await without.repository.findPending('run-1'))?.usage).toBeNull();
  });

  it('lists runs from before the migration with empty usage fields', async () => {
    const { repository } = repositoryWith([
      {
        id: 'old',
        agent_id: 'a',
        source: 'manual',
        status: 'succeeded',
        input: 'x',
        output: 'y',
        error: null,
        duration_ms: 1,
        origin_agent_id: null,
        origin_agent_name: null,
        conversation_id: null,
        created_at: new Date('2026-01-01T00:00:00Z'),
        objective: 'x',
        state: 'achieved',
        iterations: 1,
        transitions: null,
        plan: null,
        approval_decision: null,
        decided_at: null,
        rejection_reason: null,
        input_tokens: null,
        output_tokens: null,
        tokens_estimated: null,
        output_truncated: null,
      },
    ]);
    const [run] = await repository.findByAgent('a');
    expect(run).toMatchObject({
      inputTokens: null,
      outputTokens: null,
      tokensEstimated: null,
      outputTruncated: null,
    });
  });
});
