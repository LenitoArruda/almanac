import { Injectable } from '@nestjs/common';
import type { RunTransition } from '../agents/agent-loop.js';
import {
  AgentRunsRepository,
  LIVE_RUNNING_MAX_AGE_HOURS,
  type LiveRunRow,
} from '../agents/agent-runs.repository.js';
import { AgentsRepository } from '../agents/agents.repository.js';
import {
  approvalOf,
  clipTelemetryText,
  describeAction,
} from './run-telemetry.js';
import { TelemetryService } from './telemetry.service.js';
import {
  isTerminalRunState,
  chainTargetOf,
  liveStatusOf,
  type LiveAgentSnapshot,
  type LiveRunView,
  type LiveSnapshot,
} from './telemetry.types.js';

/** Active runs listed per agent; the total is always reported (CA9). */
const MAX_ACTIVE_RUNS_LISTED = 10;

/** A stored run as the live view: the current step only, truncated, no input or output. */
export function toLiveRunView(row: LiveRunRow): LiveRunView {
  const last: RunTransition | null = row.lastTransition;
  const state = row.state ?? 'starting';
  const terminal = state !== 'starting' && isTerminalRunState(state);
  return {
    runId: row.id,
    source: row.source,
    originAgentId: row.originAgentId,
    state,
    reason: clipTelemetryText(last?.reason),
    action: describeAction(last?.action),
    observation: clipTelemetryText(last?.observation),
    iteration: last?.iteration ?? row.iterations,
    approval:
      state === 'starting' ? null : approvalOf(last?.from ?? null, state),
    blocked:
      terminal && row.blockedStage && row.blockedCategory
        ? { stage: row.blockedStage, category: row.blockedCategory }
        : null,
    startedAt: row.createdAt,
    updatedAt: last?.at ?? row.createdAt,
  };
}

/**
 * The state of every agent of an account (spec 026, CA1): read when the page
 * opens and on every reconnection. The `seq` of each agent is read BEFORE the
 * database, so events with a higher `seq` are applied on top without a gap.
 */
@Injectable()
export class TelemetrySnapshotService {
  constructor(
    private readonly agents: AgentsRepository,
    private readonly runs: AgentRunsRepository,
    private readonly telemetry: TelemetryService,
  ) {}

  async snapshot(accountId: string): Promise<LiveSnapshot> {
    // Stamped before reading: a client applies events emitted at or after it.
    const serverTime = new Date().toISOString();
    const accountSeq = this.telemetry.lastSeq(
      this.telemetry.accountKey(accountId),
    );
    const owned = await this.agents.findAllByOwner(accountId);
    const seqs = new Map(
      owned.map((agent) => [agent.id, this.telemetry.lastSeq(agent.id)]),
    );
    const rows = await this.runs.findLiveRuns(owned.map((agent) => agent.id));
    const byAgent = new Map<string, LiveRunRow[]>();
    for (const row of rows) {
      const list = byAgent.get(row.agentId) ?? [];
      list.push(row);
      byAgent.set(row.agentId, list);
    }

    const agents: LiveAgentSnapshot[] = owned.map((agent) => {
      const list = (byAgent.get(agent.id) ?? []).sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      );
      const active = list.filter(isActiveRow).map(toLiveRunView);
      const latest = list[0];
      return {
        id: agent.id,
        name: agent.name,
        status: liveStatusOf(agent.status),
        chainTargetId: chainTargetOf(agent.trigger),
        seq: seqs.get(agent.id) ?? 0,
        activeRuns: active.slice(0, MAX_ACTIVE_RUNS_LISTED),
        activeRunCount: active.length,
        lastRun: latest ? toLiveRunView(latest) : null,
      };
    });
    return { serverTime, accountSeq, agents };
  }
}

/** Running (not older than the loss window, see the repository) or parked for approval. */
function isActiveRow(row: LiveRunRow): boolean {
  if (row.status === 'awaiting_approval') return true;
  return (
    row.status === 'running' &&
    Date.now() - Date.parse(row.createdAt) <
      LIVE_RUNNING_MAX_AGE_HOURS * 3_600_000
  );
}
