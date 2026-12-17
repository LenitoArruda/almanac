import { randomUUID } from 'node:crypto';
import type {
  LiveRunRow,
  AgentRunFinish,
  AgentRunProgress,
  AgentRunResponse,
  NewAgentRun,
  PendingRun,
  RunUsage,
} from './agent-runs.repository.js';
import type { ConversationTurn } from './agent.types.js';
import type { RunTransition } from './agent-loop.js';

type StoredRun = AgentRunResponse & {
  conversation: ConversationTurn[];
  originDepth: number | null;
};

/**
 * In-memory run history with the behavior of `AgentRunsRepository` that tests and
 * evals rely on (no database). Not for production use.
 */
export class InMemoryAgentRuns {
  readonly runs = new Map<string, StoredRun>();

  start(run: NewAgentRun): Promise<string> {
    const id = randomUUID();
    this.runs.set(id, {
      id,
      agentId: run.agentId,
      source: run.source,
      status: 'running',
      input: run.input,
      output: null,
      error: null,
      durationMs: 0,
      originAgentId: run.originAgentId ?? null,
      originAgentName: null,
      conversationId: run.conversationId ?? null,
      createdAt: new Date().toISOString(),
      objective: run.input,
      state: null,
      iterations: null,
      transitions: [],
      plan: null,
      approvalDecision: null,
      decidedAt: null,
      rejectionReason: null,
      inputTokens: null,
      outputTokens: null,
      tokensEstimated: null,
      outputTruncated: null,
      blockedStage: null,
      blockedCategory: null,
      conversation: run.conversation ?? [],
      originDepth: run.originDepth ?? null,
    });
    return Promise.resolve(id);
  }

  progress(id: string, progress: AgentRunProgress): Promise<void> {
    const run = this.require(id);
    run.state = progress.state;
    run.iterations = progress.iterations;
    run.transitions = progress.transitions;
    return Promise.resolve();
  }

  finish(id: string, finish: AgentRunFinish): Promise<void> {
    const run = this.require(id);
    run.status = finish.status;
    run.state = finish.state;
    run.iterations = finish.iterations;
    run.transitions = finish.transitions;
    run.output = finish.output ?? null;
    run.error = finish.error ?? null;
    run.durationMs = finish.durationMs;
    this.applyUsage(run, finish.usage);
    if (finish.block) {
      run.blockedStage = finish.block.stage;
      run.blockedCategory = finish.block.category;
    }
    return Promise.resolve();
  }

  awaitApproval(
    id: string,
    data: {
      plan: string;
      transitions: RunTransition[];
      durationMs: number;
      usage?: RunUsage;
    },
  ): Promise<void> {
    const run = this.require(id);
    run.status = 'awaiting_approval';
    run.state = 'awaiting_approval';
    run.iterations = 0;
    run.plan = data.plan;
    run.transitions = data.transitions;
    run.durationMs = data.durationMs;
    this.applyUsage(run, data.usage);
    return Promise.resolve();
  }

  findPending(id: string): Promise<PendingRun | null> {
    const run = this.runs.get(id);
    if (!run) return Promise.resolve(null);
    return Promise.resolve({
      id: run.id,
      agentId: run.agentId,
      source: run.source,
      status: run.status,
      input: run.input,
      plan: run.plan,
      transitions: run.transitions,
      conversation: run.conversation,
      conversationId: run.conversationId,
      originAgentId: run.originAgentId,
      originDepth: run.originDepth,
      usage:
        run.inputTokens === null || run.outputTokens === null
          ? null
          : {
              inputTokens: run.inputTokens,
              outputTokens: run.outputTokens,
              tokensEstimated: run.tokensEstimated ?? false,
              outputTruncated: run.outputTruncated ?? false,
            },
    });
  }

  claimApproval(id: string): Promise<boolean> {
    const run = this.runs.get(id);
    if (!run || run.status !== 'awaiting_approval')
      return Promise.resolve(false);
    run.status = 'running';
    run.approvalDecision = 'approved';
    return Promise.resolve(true);
  }

  reject(id: string): Promise<boolean> {
    const run = this.runs.get(id);
    if (!run || run.status !== 'awaiting_approval')
      return Promise.resolve(false);
    run.status = 'rejected';
    run.approvalDecision = 'rejected';
    return Promise.resolve(true);
  }

  findByAgent(agentId: string): Promise<AgentRunResponse[]> {
    return Promise.resolve(
      [...this.runs.values()]
        .filter((run) => run.agentId === agentId)
        .map(({ conversation: _c, originDepth: _d, ...run }) => {
          void _c;
          void _d;
          return run;
        }),
    );
  }

  findLiveRuns(agentIds: string[]): Promise<LiveRunRow[]> {
    const wanted = new Set(agentIds);
    const mine = [...this.runs.values()].filter((run) =>
      wanted.has(run.agentId),
    );
    const latest = new Map<string, StoredRun>();
    for (const run of mine) latest.set(run.agentId, run);
    return Promise.resolve(
      mine
        .filter(
          (run) =>
            run.status === 'running' ||
            run.status === 'awaiting_approval' ||
            latest.get(run.agentId) === run,
        )
        .reverse()
        .map((run) => ({
          id: run.id,
          agentId: run.agentId,
          source: run.source,
          status: run.status,
          state: run.state,
          iterations: run.iterations,
          originAgentId: run.originAgentId,
          createdAt: run.createdAt,
          lastTransition: run.transitions.at(-1) ?? null,
          approvalDecision: run.approvalDecision,
          blockedStage: run.blockedStage,
          blockedCategory: run.blockedCategory,
        })),
    );
  }

  /** The most recent run of an agent, for assertions. */
  last(agentId?: string): StoredRun | undefined {
    const all = [...this.runs.values()].filter(
      (run) => !agentId || run.agentId === agentId,
    );
    return all.at(-1);
  }

  private require(id: string): StoredRun {
    const run = this.runs.get(id);
    if (!run) throw new Error(`Unknown run ${id}`);
    return run;
  }

  private applyUsage(run: StoredRun, usage: RunUsage | undefined): void {
    if (!usage) return;
    run.inputTokens = usage.inputTokens;
    run.outputTokens = usage.outputTokens;
    run.tokensEstimated = usage.tokensEstimated;
    run.outputTruncated = usage.outputTruncated;
  }
}
