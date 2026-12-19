import type {
  LiveAgentSnapshot,
  LiveAgentStatus,
  LiveRunState,
  LiveRunView,
  LiveSnapshot,
  TelemetryChannel,
  TelemetryEvent,
} from "@/lib/api/telemetry";

/**
 * The live view of the agents as a pure state machine (spec 026). It takes a
 * snapshot and events, in any order and with repeats, and keeps every agent
 * at its newest known state: an event only applies when its `seq` is newer than
 * what is already known for that run, so a state never goes backwards (CA9).
 */

export type RunLive = LiveRunView & {
  /** `seq` of the last event (or the snapshot) this run was updated from. */
  seq: number;
};

export type AgentLive = {
  id: string;
  name: string;
  status: LiveAgentStatus;
  /** When the name/status were last confirmed (ISO); older events are ignored. */
  metaAt: string;
  /** Target of the enabled "Agent" trigger (spec 029), confirmed at `metaAt`. */
  chainTargetId?: string | null;
  runs: Record<string, RunLive>;
};

export type LiveState = {
  agents: Record<string, AgentLive>;
  /** Agents seen removed: a late creation event must not bring them back. */
  removed: Record<string, true>;
  accountSeq: number;
};

export const EMPTY_STATE: LiveState = {
  agents: {},
  removed: {},
  accountSeq: 0,
};

const TERMINAL: readonly LiveRunState[] = [
  "achieved",
  "exhausted",
  "failed",
  "rejected",
  "blocked",
];

export const isTerminal = (state: LiveRunState) => TERMINAL.includes(state);

/** Finished runs kept per agent beyond the active ones. */
const KEEP_FINISHED = 3;

function prune(runs: Record<string, RunLive>): Record<string, RunLive> {
  const finished = Object.values(runs)
    .filter((run) => isTerminal(run.state))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const drop = new Set(finished.slice(KEEP_FINISHED).map((run) => run.runId));
  if (drop.size === 0) return runs;
  return Object.fromEntries(
    Object.entries(runs).filter(([id]) => !drop.has(id)),
  );
}

function fromSnapshotAgent(
  agent: LiveAgentSnapshot,
  serverTime: string,
  previous: AgentLive | undefined,
): AgentLive {
  const incoming = new Map<string, LiveRunView>();
  for (const run of agent.activeRuns) incoming.set(run.runId, run);
  if (agent.lastRun) incoming.set(agent.lastRun.runId, agent.lastRun);

  const runs: Record<string, RunLive> = {};
  for (const [runId, view] of incoming) {
    const local = previous?.runs[runId];
    // What the stream already delivered past the snapshot is newer: keep it.
    runs[runId] =
      local && local.seq > agent.seq ? local : { ...view, seq: agent.seq };
  }
  // A run newer than the snapshot (it started after it was taken) stays.
  for (const local of Object.values(previous?.runs ?? {})) {
    if (!runs[local.runId] && local.seq > agent.seq) runs[local.runId] = local;
  }
  const keepMeta = previous && previous.metaAt > serverTime;
  return {
    id: agent.id,
    name: keepMeta ? previous.name : agent.name,
    status: keepMeta ? previous.status : agent.status,
    metaAt: keepMeta ? previous.metaAt : serverTime,
    chainTargetId: keepMeta
      ? previous.chainTargetId
      : (agent.chainTargetId ?? null),
    runs: prune(runs),
  };
}

/**
 * Applies a snapshot. With `replace` the set of agents becomes exactly the
 * snapshot's (first load and reconnection); without it, agents the snapshot
 * does not list are kept (a refresh while a creation is in flight).
 */
export function applySnapshot(
  state: LiveState,
  snapshot: LiveSnapshot,
  options: { replace: boolean },
): LiveState {
  const agents: Record<string, AgentLive> = options.replace
    ? {}
    : { ...state.agents };
  for (const agent of snapshot.agents) {
    agents[agent.id] = fromSnapshotAgent(
      agent,
      snapshot.serverTime,
      state.agents[agent.id],
    );
  }
  const removed = options.replace ? {} : state.removed;
  return {
    agents,
    removed,
    accountSeq: Math.max(state.accountSeq, snapshot.accountSeq),
  };
}

function applyRunEvent(
  agent: AgentLive,
  event: Extract<
    TelemetryEvent,
    { type: "run.started" | "run.state" | "run.finished" }
  >,
): AgentLive {
  const existing = agent.runs[event.runId];
  if (existing && event.seq <= existing.seq) return agent;
  const base: RunLive = existing ?? {
    runId: event.runId,
    source: event.source,
    originAgentId: event.originAgentId,
    state: "starting",
    reason: null,
    action: null,
    observation: null,
    iteration: null,
    approval: null,
    blocked: null,
    startedAt: event.startedAt,
    updatedAt: event.at,
    seq: 0,
  };
  let next: RunLive = { ...base, seq: event.seq, updatedAt: event.at };
  if (event.type === "run.state") {
    // A final state is final: a late intermediate event never reopens it.
    if (isTerminal(base.state)) return agent;
    next = {
      ...next,
      state: event.state,
      reason: event.reason,
      action: event.action,
      observation: event.observation,
      iteration: event.iteration,
      approval: event.approval,
      blocked: event.blocked,
    };
  } else if (event.type === "run.finished") {
    next = { ...next, state: event.state };
  } else if (existing) {
    // run.started for a run already known (e.g. seeded by the snapshot).
    next = { ...existing, seq: Math.max(existing.seq, event.seq) };
  }
  return { ...agent, runs: prune({ ...agent.runs, [event.runId]: next }) };
}

/** Applies one telemetry event received on a channel. Unknown agents are ignored. */
export function applyEvent(
  state: LiveState,
  channel: TelemetryChannel,
  event: TelemetryEvent,
): LiveState {
  if (channel === "account") {
    if (event.type === "agent.created") {
      if (state.removed[event.agentId] || state.agents[event.agentId]) {
        return state;
      }
      return {
        ...state,
        accountSeq: Math.max(state.accountSeq, event.seq),
        agents: {
          ...state.agents,
          [event.agentId]: {
            id: event.agentId,
            name: event.name,
            status: event.status,
            metaAt: event.at,
            chainTargetId: event.chainTargetId ?? null,
            runs: {},
          },
        },
      };
    }
  }

  if (event.type === "agent.removed") {
    if (!state.agents[event.agentId]) return state;
    const { [event.agentId]: _gone, ...rest } = state.agents;
    void _gone;
    return {
      ...state,
      agents: rest,
      removed: { ...state.removed, [event.agentId]: true },
    };
  }

  const agent = state.agents[event.agentId];
  if (!agent) return state;

  if (event.type === "agent.updated" || event.type === "agent.created") {
    if (event.at < agent.metaAt) return state;
    return {
      ...state,
      agents: {
        ...state.agents,
        [agent.id]: {
          ...agent,
          name: event.name,
          status: event.status,
          metaAt: event.at,
          // An event from before spec 029 has no field: keep what is known.
          chainTargetId:
            event.chainTargetId === undefined
              ? agent.chainTargetId
              : event.chainTargetId,
        },
      },
    };
  }

  // A chain pulse is transient (the scene animates it); it changes no state.
  if (event.type === "chain.triggered") return state;

  const updated = applyRunEvent(agent, event);
  if (updated === agent) return state;
  return { ...state, agents: { ...state.agents, [agent.id]: updated } };
}

export function activeRunsOf(agent: AgentLive): RunLive[] {
  return Object.values(agent.runs)
    .filter((run) => !isTerminal(run.state))
    .sort(newestFirst);
}

const newestFirst = (a: RunLive, b: RunLive) =>
  b.startedAt.localeCompare(a.startedAt) || b.seq - a.seq;

/** The run to show: the most recent active one, else the most recent finished (CA7, CA9). */
export function displayRunOf(agent: AgentLive): RunLive | null {
  const active = activeRunsOf(agent);
  if (active[0]) return active[0];
  return Object.values(agent.runs).sort(newestFirst)[0] ?? null;
}

export type AgentRow = {
  agent: AgentLive;
  run: RunLive | null;
  activeCount: number;
};

/** Rows for the list, ordered by name. */
export function rowsOf(state: LiveState): AgentRow[] {
  return Object.values(state.agents)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map((agent) => ({
      agent,
      run: displayRunOf(agent),
      activeCount: activeRunsOf(agent).length,
    }));
}

/** One chain line: an enabled "Agent" trigger whose two agents are both in the office (spec 029). */
export type ChainLink = {
  /** Stable key of the link, `origin>target`. */
  id: string;
  originId: string;
  targetId: string;
};

/** The chain lines of the current state, ordered by id; a link to an unknown agent is left out. */
export function chainLinksOf(state: LiveState): ChainLink[] {
  const links: ChainLink[] = [];
  for (const agent of Object.values(state.agents)) {
    const targetId = agent.chainTargetId;
    if (!targetId || targetId === agent.id || !state.agents[targetId]) continue;
    links.push({
      id: `${agent.id}>${targetId}`,
      originId: agent.id,
      targetId,
    });
  }
  return links.sort((a, b) => a.id.localeCompare(b.id));
}
