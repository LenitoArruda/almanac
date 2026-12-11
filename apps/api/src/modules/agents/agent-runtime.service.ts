import { Injectable, Logger } from '@nestjs/common';
import { Agent } from '@mastra/core/agent';
import { z } from 'zod';
import type { AgentRecord, ConversationTurn } from './agent.types.js';
import {
  describeEnabledTools,
  executeTool,
  validateToolCall,
} from '../tools/tools.registry.js';
import { AgentsRepository } from './agents.repository.js';
import {
  AgentRunsRepository,
  type AgentRunSource,
} from './agent-runs.repository.js';
import {
  runAgentLoop,
  type LoopDecision,
  type LoopObservation,
  type LoopOutcome,
  type LoopSnapshot,
} from './agent-loop.js';

export type AgentInvocationInput = {
  source: 'webhook' | 'cron';
  payload?: unknown;
};

const MAX_STORED_ERROR = 500;
const MAX_STORED_VALUE = 2000;
const DEFAULT_MAX_ITERATIONS = 10;
const DEFAULT_MAX_DURATION_MS = 120_000;
const DEFAULT_CHAIN_MAX_DEPTH = 5;

/** Set when a run was started by another agent's trigger (spec 005). */
export type RunOrigin = { agentId: string; depth: number };

/** Masks provider secrets in any text stored or logged. */
export function maskSecrets(raw: string): string {
  return raw
    .replace(/sk-[A-Za-z0-9_*.-]+/g, 'sk-***')
    .replace(/Bearer\s+\S+/gi, 'Bearer ***');
}

/** Keeps a short, human-readable error for the history without provider secrets. */
export function sanitizeRunError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return maskSecrets(raw).slice(0, MAX_STORED_ERROR);
}

/** Serializes a value for the history: secrets masked, size limited. */
export function clipStoredValue(value: unknown): string {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return maskSecrets(text ?? '').slice(0, MAX_STORED_VALUE);
}

const decisionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('tool'), tool: z.string(), args: z.unknown() }),
  z.object({ action: z.literal('final'), answer: z.string() }),
]);

/** Extracts and validates the model decision (JSON, optionally fenced). */
export function parseDecision(
  text: string,
  enabledTools: string[],
): LoopDecision {
  const unfenced = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  const start = unfenced.indexOf('{');
  const end = unfenced.lastIndexOf('}');
  if (start === -1 || end <= start) {
    return { kind: 'invalid', reason: 'the reply was not a JSON object' };
  }
  let raw: unknown;
  try {
    raw = JSON.parse(unfenced.slice(start, end + 1));
  } catch {
    return { kind: 'invalid', reason: 'the reply was not valid JSON' };
  }
  const parsed = decisionSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      kind: 'invalid',
      reason: 'expected {"action":"tool",...} or {"action":"final",...}',
    };
  }
  if (parsed.data.action === 'final') {
    return { kind: 'final', answer: parsed.data.answer };
  }
  const check = validateToolCall(
    enabledTools,
    parsed.data.tool,
    parsed.data.args ?? {},
  );
  if (!check.ok) return { kind: 'invalid', reason: check.reason };
  return { kind: 'tool', tool: parsed.data.tool, args: check.args };
}

/** Etapa Perceber: assembles what the agent knows in this iteration. */
export function buildPerception(
  objective: string,
  history: LoopObservation[],
  tools: ReturnType<typeof describeEnabledTools>,
  conversation: ConversationTurn[] = [],
): string {
  const lines: string[] = [];
  if (conversation.length > 0) {
    lines.push(
      'CONVERSATION SO FAR (the OBJECTIVE below is the latest user message):',
      ...conversation.map(
        (turn) =>
          `${turn.role === 'user' ? 'User' : 'Assistant'}: ${turn.content}`,
      ),
      '',
    );
  }
  lines.push(`OBJECTIVE:\n${objective}`, '');
  if (tools.length === 0) {
    lines.push('TOOLS: none. Answer directly.');
  } else {
    lines.push(
      'TOOLS (you may call exactly one per step):',
      ...tools.map(
        (tool) =>
          `- ${tool.id}: ${tool.description} Arguments (JSON schema): ${JSON.stringify(tool.parameters)}`,
      ),
    );
  }
  lines.push('');
  if (history.length === 0) {
    lines.push('PREVIOUS STEPS: none yet.');
  } else {
    lines.push(
      'PREVIOUS STEPS:',
      ...history.map(
        (item) =>
          `#${item.iteration} ${
            item.tool
              ? `called ${item.tool} with ${clipStoredValue(item.args)}`
              : 'no action'
          } -> ${item.result}`,
      ),
    );
  }
  lines.push(
    '',
    'Reply with ONLY one JSON object, no other text:',
    '{"action":"tool","tool":"<tool id>","args":{...}} to use a tool, or',
    '{"action":"final","answer":"<final answer>"} when the objective is achieved.',
  );
  return lines.join('\n');
}

export class AgentRunFailedError extends Error {}

@Injectable()
export class AgentRuntimeService {
  private readonly logger = new Logger(AgentRuntimeService.name);

  constructor(
    private readonly runsRepository: AgentRunsRepository,
    private readonly agentsRepository: AgentsRepository,
  ) {}

  private get chainMaxDepth(): number {
    return positiveInt(
      process.env.AGENT_CHAIN_MAX_DEPTH,
      DEFAULT_CHAIN_MAX_DEPTH,
    );
  }

  private get maxIterations(): number {
    return positiveInt(
      process.env.AGENT_LOOP_MAX_ITERATIONS,
      DEFAULT_MAX_ITERATIONS,
    );
  }

  private get maxDurationMs(): number {
    return positiveInt(
      process.env.AGENT_LOOP_MAX_DURATION_MS,
      DEFAULT_MAX_DURATION_MS,
    );
  }

  /** Mastra is used only as the model client: one generation per decision, no tools. */
  private buildAgent(agent: AgentRecord): Agent {
    return new Agent({
      id: agent.id,
      name: agent.name,
      instructions: agent.instructions,
      model: agent.model,
    });
  }

  /** Runs the platform loop, mirrors it in the run history and returns the final answer. */
  private async execute(
    agent: AgentRecord,
    source: AgentRunSource,
    prompt: string,
    origin?: RunOrigin,
    conversation: ConversationTurn[] = [],
  ): Promise<string> {
    const startedAt = Date.now();
    const runId = await this.startRecord(agent, source, prompt, origin);
    const model = this.buildAgent(agent);

    const outcome = await runAgentLoop({
      objective: prompt,
      // Single shot is one generation; loop mode honours the agent's own limit.
      maxIterations:
        agent.executionMode === 'loop'
          ? Math.min(agent.maxIterations, this.maxIterations)
          : 1,
      maxDurationMs: this.maxDurationMs,
      now: Date.now,
      clip: clipStoredValue,
      decide: async ({ objective, history }) => {
        if (agent.executionMode === 'single_shot') {
          // One plain generation, no tools: the reply is the final answer.
          const result = await model.generate(
            conversation.length > 0
              ? [
                  ...conversation.map((turn) =>
                    turn.role === 'user'
                      ? { role: 'user' as const, content: turn.content }
                      : { role: 'assistant' as const, content: turn.content },
                  ),
                  { role: 'user' as const, content: objective },
                ]
              : objective,
            {
              modelSettings: { temperature: agent.temperature },
            },
          );
          return { kind: 'final', answer: result.text };
        }
        const perception = buildPerception(
          objective,
          history,
          describeEnabledTools(agent.tools),
          conversation,
        );
        const result = await model.generate(perception, {
          modelSettings: { temperature: agent.temperature },
        });
        return parseDecision(result.text, agent.tools);
      },
      act: (tool, args) => executeTool(agent.tools, tool, args),
      onChange: (snapshot) => this.recordProgress(runId, agent, snapshot),
    });

    await this.recordFinish(runId, agent, outcome, Date.now() - startedAt);
    const output = this.settle(agent, source, outcome);
    // Chained after a successful run; never delays or affects this run (spec 005).
    if (agent.trigger?.agent?.enabled) {
      void this.triggerNextAgent(agent, output, origin?.depth ?? 0);
    }
    return output;
  }

  /** Runs the configured target agent with this run's output as its input. */
  async triggerNextAgent(
    agent: AgentRecord,
    output: string,
    depth: number,
  ): Promise<void> {
    const targetId = agent.trigger?.agent?.agentId;
    if (!targetId) return;
    const label = `Agent trigger ${agent.id} -> ${targetId}`;
    if (depth + 1 > this.chainMaxDepth) {
      this.logger.warn(
        `${label} skipped: chain depth limit (${this.chainMaxDepth}) reached`,
      );
      return;
    }
    try {
      const target = await this.agentsRepository.findById(targetId);
      if (!target || target.status !== 'active') {
        this.logger.warn(`${label} skipped: target missing or not active`);
        return;
      }
      await this.execute(target, 'agent', output, {
        agentId: agent.id,
        depth: depth + 1,
      });
    } catch (error) {
      // The failed run is already in the target's history.
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`${label} failed: ${message}`);
    }
  }

  private settle(
    agent: AgentRecord,
    source: AgentRunSource,
    outcome: LoopOutcome,
  ): string {
    const label = `Agent ${agent.id} (${agent.name}) via ${source}`;
    if (outcome.state === 'achieved') {
      this.logger.log(
        `${label} achieved the objective in ${outcome.snapshot.iterations} iteration(s)`,
      );
      return outcome.output;
    }
    if (outcome.state === 'exhausted') {
      this.logger.error(`${label} stopped: ${outcome.reason}`);
      throw new AgentRunFailedError(outcome.reason);
    }
    const message =
      outcome.error instanceof Error
        ? outcome.error.message
        : String(outcome.error);
    this.logger.error(`${label} failed: ${message}`);
    throw outcome.error instanceof Error
      ? outcome.error
      : new AgentRunFailedError(message);
  }

  private async startRecord(
    agent: AgentRecord,
    source: AgentRunSource,
    input: string,
    origin?: RunOrigin,
  ): Promise<string | null> {
    try {
      return await this.runsRepository.start({
        agentId: agent.id,
        source,
        input,
        originAgentId: origin?.agentId ?? null,
      });
    } catch (error) {
      this.warnRecord(agent, error);
      return null;
    }
  }

  private async recordProgress(
    runId: string | null,
    agent: AgentRecord,
    snapshot: LoopSnapshot,
  ): Promise<void> {
    if (!runId) return;
    try {
      await this.runsRepository.progress(runId, snapshot);
    } catch (error) {
      // History is best-effort: never let it break the run itself.
      this.warnRecord(agent, error);
    }
  }

  private async recordFinish(
    runId: string | null,
    agent: AgentRecord,
    outcome: LoopOutcome,
    durationMs: number,
  ): Promise<void> {
    if (!runId) return;
    const base = { ...outcome.snapshot, durationMs };
    try {
      if (outcome.state === 'achieved') {
        await this.runsRepository.finish(runId, {
          ...base,
          status: 'succeeded',
          output: outcome.output,
        });
      } else {
        await this.runsRepository.finish(runId, {
          ...base,
          status: 'failed',
          error:
            outcome.state === 'exhausted'
              ? outcome.reason
              : sanitizeRunError(outcome.error),
        });
      }
    } catch (error) {
      this.warnRecord(agent, error);
    }
  }

  private warnRecord(agent: AgentRecord, error: unknown): void {
    const message = error instanceof Error ? error.message : String(error);
    this.logger.warn(`Could not record run for agent ${agent.id}: ${message}`);
  }

  async invoke(agent: AgentRecord, input: AgentInvocationInput): Promise<void> {
    const prompt =
      input.source === 'webhook'
        ? `Webhook trigger payload:\n${JSON.stringify(input.payload ?? null)}`
        : (agent.trigger?.cron?.prompt ??
          'Cron trigger fired. Execute your instructions for this scheduled run.');

    await this.execute(agent, input.source, prompt);
  }

  /** Runs the agent once with a user prompt and waits for the final answer. */
  async run(
    agent: AgentRecord,
    prompt: string,
    conversation: ConversationTurn[] = [],
  ): Promise<string> {
    return this.execute(agent, 'manual', prompt, undefined, conversation);
  }
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}
