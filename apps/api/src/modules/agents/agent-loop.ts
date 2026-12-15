export type RunState =
  | 'planning'
  | 'awaiting_approval'
  | 'rejected'
  | 'perceiving'
  | 'reasoning'
  | 'acting'
  | 'observing'
  | 'iterating'
  | 'achieved'
  | 'exhausted'
  | 'failed';

export type ActiveState = Exclude<
  RunState,
  'awaiting_approval' | 'rejected' | 'achieved' | 'exhausted' | 'failed'
>;

/** Which cache layer served a step (spec 014); absent when the origin was called. */
export type CacheLayerName = 'redis' | 'postgres';

export type RunTransition = {
  from: RunState | null;
  to: RunState;
  reason: string;
  at: string;
  iteration: number | null;
  action?: { tool: string; args: unknown };
  observation?: string;
  cache?: CacheLayerName;
};

const ACTIVE_STATES: ActiveState[] = [
  'planning',
  'perceiving',
  'reasoning',
  'acting',
  'observing',
  'iterating',
];

/** Allowed transitions. `failed` and time-based `exhausted` are allowed from any active state. */
const ALLOWED: Record<string, RunState[]> = {
  start: ['perceiving', 'planning'],
  // Approval gate (spec 015): the plan is written, then a human decides.
  planning: ['awaiting_approval'],
  awaiting_approval: ['perceiving', 'rejected', 'failed'],
  perceiving: ['reasoning'],
  reasoning: ['acting', 'achieved', 'iterating'],
  acting: ['observing'],
  observing: ['iterating'],
  iterating: ['perceiving', 'exhausted'],
};

export function isActiveState(state: RunState | null): state is ActiveState {
  return state !== null && ACTIVE_STATES.includes(state as ActiveState);
}

export function isTransitionAllowed(
  from: RunState | null,
  to: RunState,
): boolean {
  if (isActiveState(from) && (to === 'failed' || to === 'exhausted')) {
    return true;
  }
  return (ALLOWED[from ?? 'start'] ?? []).includes(to);
}

export type LoopDecision = (
  | { kind: 'tool'; tool: string; args: unknown }
  | { kind: 'final'; answer: string }
  | { kind: 'invalid'; reason: string }
) & { cache?: CacheLayerName };

export type LoopObservation = {
  iteration: number;
  tool: string | null;
  args: unknown;
  result: string;
};

export type LoopSnapshot = {
  state: RunState;
  iterations: number;
  transitions: RunTransition[];
};

export type LoopDeps = {
  objective: string;
  maxIterations: number;
  maxDurationMs: number;
  now: () => number;
  /** Etapa Perceber → Raciocinar: asks the model for the next step. */
  decide: (context: {
    objective: string;
    history: LoopObservation[];
    iteration: number;
  }) => Promise<LoopDecision>;
  /** Etapa Agir: executes an enabled tool; rejects on tool errors. */
  act: (tool: string, args: unknown) => Promise<unknown>;
  /** Cache layer that served the last `act`, if any; read once after each action (spec 014). */
  takeActCache?: () => CacheLayerName | undefined;
  /** Best-effort persistence hook, called after every transition. */
  onChange: (snapshot: LoopSnapshot) => Promise<void> | void;
  /** Continues an earlier timeline (an approved run resumes from `awaiting_approval`, spec 015). */
  startFrom?: { state: RunState; transitions: RunTransition[] };
  /** Reason of the first move into Perceber. Default: `run started`. */
  startReason?: string;
  /** Formats values stored in history (masking and truncation). */
  clip: (value: unknown) => string;
  /** Masks and bounds tool arguments before they are stored in the timeline. */
  sanitizeArgs?: (args: unknown) => unknown;
};

export type LoopOutcome =
  | { state: 'achieved'; output: string; snapshot: LoopSnapshot }
  | { state: 'exhausted'; reason: string; snapshot: LoopSnapshot }
  | { state: 'failed'; error: unknown; snapshot: LoopSnapshot };

/**
 * Platform-owned agent loop: Perceber → Raciocinar → Agir → Observar → Iterar.
 * The model is only asked for decisions; ordering, limits and state live here.
 */
export async function runAgentLoop(deps: LoopDeps): Promise<LoopOutcome> {
  const startedAt = deps.now();
  const transitions: RunTransition[] = [...(deps.startFrom?.transitions ?? [])];
  const history: LoopObservation[] = [];
  let state: RunState | null = deps.startFrom?.state ?? null;
  let iteration = 0;

  const snapshot = (): LoopSnapshot => ({
    state: state as RunState,
    iterations: iteration,
    transitions: [...transitions],
  });

  const move = async (
    to: RunState,
    reason: string,
    extra: Pick<RunTransition, 'action' | 'observation' | 'cache'> = {},
  ): Promise<void> => {
    if (!isTransitionAllowed(state, to)) {
      throw new Error(`Invalid transition ${String(state)} -> ${to}`);
    }
    transitions.push({
      from: state,
      to,
      reason,
      at: new Date(deps.now()).toISOString(),
      iteration: iteration > 0 ? iteration : null,
      ...extra,
    });
    state = to;
    try {
      await deps.onChange(snapshot());
    } catch {
      // Persistence is best-effort and must never break the run.
    }
  };

  const storedArgs = (args: unknown): unknown =>
    deps.sanitizeArgs ? deps.sanitizeArgs(args) : args;

  const timeExceeded = () => deps.now() - startedAt > deps.maxDurationMs;

  /** Returns an outcome when the time limit was hit before the next stage. */
  const checkTime = async (): Promise<LoopOutcome | null> => {
    if (!timeExceeded()) return null;
    await move('exhausted', 'time limit reached');
    return {
      state: 'exhausted',
      reason: 'time limit reached',
      snapshot: snapshot(),
    };
  };

  try {
    iteration = 1;
    await move('perceiving', deps.startReason ?? 'run started');

    for (;;) {
      let outcome = await checkTime();
      if (outcome) return outcome;

      await move('reasoning', 'context assembled');
      const decision = await deps.decide({
        objective: deps.objective,
        history: [...history],
        iteration,
      });

      if (decision.kind === 'final') {
        await move(
          'achieved',
          'objective achieved',
          decision.cache ? { cache: decision.cache } : {},
        );
        return {
          state: 'achieved',
          output: decision.answer,
          snapshot: snapshot(),
        };
      }

      if (decision.kind === 'invalid') {
        const result = `Invalid decision: ${decision.reason}`;
        history.push({ iteration, tool: null, args: null, result });
        await move('iterating', 'invalid model decision', {
          observation: deps.clip(result),
          ...(decision.cache ? { cache: decision.cache } : {}),
        });
      } else {
        outcome = await checkTime();
        if (outcome) return outcome;

        await move('acting', 'model chose a tool', {
          action: { tool: decision.tool, args: storedArgs(decision.args) },
          ...(decision.cache ? { cache: decision.cache } : {}),
        });
        let result: string;
        let actCache: CacheLayerName | undefined;
        try {
          result = deps.clip(await deps.act(decision.tool, decision.args));
          actCache = deps.takeActCache?.();
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          result = deps.clip(`Tool error: ${message}`);
        }
        history.push({
          iteration,
          tool: decision.tool,
          args: decision.args,
          result,
        });
        await move('observing', 'action completed', {
          action: { tool: decision.tool, args: storedArgs(decision.args) },
          observation: result,
          ...(actCache ? { cache: actCache } : {}),
        });
        await move('iterating', 'observation recorded');
      }

      if (iteration >= deps.maxIterations) {
        await move('exhausted', 'iteration limit reached');
        return {
          state: 'exhausted',
          reason: 'iteration limit reached',
          snapshot: snapshot(),
        };
      }

      iteration += 1;
      await move('perceiving', 'objective not achieved yet');
    }
  } catch (error) {
    if (isActiveState(state)) {
      await move('failed', 'unrecoverable error').catch(() => undefined);
    }
    return { state: 'failed', error, snapshot: snapshot() };
  }
}
