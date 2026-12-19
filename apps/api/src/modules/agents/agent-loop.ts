import { LimitReachedError } from './run-limits.config.js';
import type { DeadlineGuard } from './run-deadline.js';
import type { GuardrailCategory } from './guardrails.js';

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
  | 'failed'
  | 'blocked';

export type ActiveState = Exclude<
  RunState,
  | 'awaiting_approval'
  | 'rejected'
  | 'achieved'
  | 'exhausted'
  | 'failed'
  | 'blocked'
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
  /** The model reply of this step was cut by the output token limit (spec 017, CA2). */
  truncated?: boolean;
};

const ACTIVE_STATES: ActiveState[] = [
  'planning',
  'perceiving',
  'reasoning',
  'acting',
  'observing',
  'iterating',
];

/**
 * Allowed transitions. `failed`, time-based `exhausted` and a guardrail's
 * `blocked` (spec 018) are allowed from any active state.
 */
const ALLOWED: Record<string, RunState[]> = {
  // A run whose input a guardrail refused never starts: it is blocked at once.
  start: ['perceiving', 'planning', 'blocked'],
  // Approval gate (spec 015): the plan is written, then a human decides.
  planning: ['awaiting_approval'],
  awaiting_approval: ['perceiving', 'rejected', 'failed', 'blocked'],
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
  if (
    isActiveState(from) &&
    (to === 'failed' || to === 'exhausted' || to === 'blocked')
  ) {
    return true;
  }
  return (ALLOWED[from ?? 'start'] ?? []).includes(to);
}

export type LoopDecision = (
  | { kind: 'tool'; tool: string; args: unknown }
  | { kind: 'final'; answer: string }
  | { kind: 'invalid'; reason: string }
) & { cache?: CacheLayerName; truncated?: boolean };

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
  /**
   * Hard time limit (spec 017, CA6): every `decide` and `act` is raced against
   * it, so a call that hangs cannot outlive the limit.
   */
  deadline?: DeadlineGuard;
  /** Throws `LimitReachedError` when the run's token budget is spent (spec 017, CA3). */
  ensureTokens?: () => void;
  /**
   * Output guardrails (spec 018, CA7): called with the final answer before the
   * run is `achieved`. A result blocks the run (the answer is not delivered);
   * a throw fails it. It bounds itself by the run's limits, so the loop does
   * not race it.
   */
  verifyFinal?: (
    answer: string,
  ) => Promise<{ category: GuardrailCategory } | null>;
  /**
   * Tools that change something outside the run (create an issue). If one of
   * them failed and was not later retried with success, a final answer cannot
   * claim the objective was achieved: the run ends as failed instead.
   */
  sideEffectTools?: readonly string[];
};

export type LoopOutcome =
  | { state: 'achieved'; output: string; snapshot: LoopSnapshot }
  | { state: 'exhausted'; reason: string; snapshot: LoopSnapshot }
  | {
      state: 'blocked';
      stage: 'output';
      category: GuardrailCategory;
      snapshot: LoopSnapshot;
    }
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
  /** Side-effect tools whose last call failed, with the error shown to the model. */
  const unresolvedFailures = new Map<string, string>();

  const snapshot = (): LoopSnapshot => ({
    state: state as RunState,
    iterations: iteration,
    transitions: [...transitions],
  });

  const move = async (
    to: RunState,
    reason: string,
    extra: Pick<
      RunTransition,
      'action' | 'observation' | 'cache' | 'truncated'
    > = {},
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

  const exhausted = async (reason: string): Promise<LoopOutcome> => {
    await move('exhausted', reason);
    return { state: 'exhausted', reason, snapshot: snapshot() };
  };

  /**
   * Returns an outcome when the time limit or the token budget was hit before
   * the next stage (spec 017): no new model call or tool starts after it.
   */
  const checkLimits = async (): Promise<LoopOutcome | null> => {
    try {
      deps.deadline?.ensureAlive();
      deps.ensureTokens?.();
    } catch (error) {
      if (error instanceof LimitReachedError) return exhausted(error.reason);
      throw error;
    }
    return timeExceeded() ? exhausted('time limit reached') : null;
  };

  /** Races a call against the hard time limit, when there is one. */
  function guarded<T>(call: Promise<T>): Promise<T> {
    return deps.deadline ? deps.deadline.race(call) : call;
  }

  try {
    iteration = 1;
    await move('perceiving', deps.startReason ?? 'run started');

    for (;;) {
      let outcome = await checkLimits();
      if (outcome) return outcome;

      await move('reasoning', 'context assembled');
      const decision = await guarded(
        deps.decide({
          objective: deps.objective,
          history: [...history],
          iteration,
        }),
      );

      if (decision.kind === 'final') {
        if (unresolvedFailures.size > 0) {
          const [tool, message] = [...unresolvedFailures][0] as [
            string,
            string,
          ];
          return exhausted(
            `Tool ${tool} failed and was not completed: ${message}`,
          );
        }
        const blocked = await deps.verifyFinal?.(decision.answer);
        if (blocked) {
          await move(
            'blocked',
            `output blocked by a guardrail (${blocked.category})`,
          );
          return {
            state: 'blocked',
            stage: 'output',
            category: blocked.category,
            snapshot: snapshot(),
          };
        }
        await move(
          'achieved',
          decision.truncated
            ? 'objective achieved (output truncated by the token limit)'
            : 'objective achieved',
          {
            ...(decision.cache ? { cache: decision.cache } : {}),
            ...(decision.truncated ? { truncated: true } : {}),
          },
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
          ...(decision.truncated ? { truncated: true } : {}),
        });
      } else {
        outcome = await checkLimits();
        if (outcome) return outcome;

        await move('acting', 'model chose a tool', {
          action: { tool: decision.tool, args: storedArgs(decision.args) },
          ...(decision.cache ? { cache: decision.cache } : {}),
        });
        let result: string;
        let actCache: CacheLayerName | undefined;
        try {
          result = deps.clip(
            await guarded(deps.act(decision.tool, decision.args)),
          );
          actCache = deps.takeActCache?.();
          unresolvedFailures.delete(decision.tool);
        } catch (error) {
          // A limit is not a tool failure: it ends the run (handled below).
          if (error instanceof LimitReachedError) throw error;
          const message =
            error instanceof Error ? error.message : String(error);
          result = deps.clip(`Tool error: ${message}`);
          if (deps.sideEffectTools?.includes(decision.tool)) {
            unresolvedFailures.set(decision.tool, message);
          }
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
    if (error instanceof LimitReachedError && isActiveState(state)) {
      // Time or token budget hit during a call: the run is exhausted, never failed.
      await move('exhausted', error.reason).catch(() => undefined);
      return { state: 'exhausted', reason: error.reason, snapshot: snapshot() };
    }
    if (isActiveState(state)) {
      await move('failed', 'unrecoverable error').catch(() => undefined);
    }
    return { state: 'failed', error, snapshot: snapshot() };
  }
}
