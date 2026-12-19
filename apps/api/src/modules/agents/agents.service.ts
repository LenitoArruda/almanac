import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Optional,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { validateCronExpression } from 'cron';
import {
  createAgentSchema,
  rejectRunSchema,
  runAgentSchema,
  updateAgentSchema,
} from './agent.schema.js';
import type {
  AgentRecord,
  AgentResponse,
  AgentTrigger,
  AgentTriggerInput,
  CreateAgentInput,
  UpdateAgentInput,
} from './agent.types.js';
import { toAgentResponse } from './agent.types.js';
import { AgentsRepository } from './agents.repository.js';
import { AgentTriggerService } from './agent-trigger.service.js';
import { isKnownToolId } from '../tools/tools.registry.js';
import { SecurityLog } from '../auth/security-log.js';
import {
  RunAdmission,
  RunLimitError,
  accountKeyOf,
  tooManyRuns,
  type RunLease,
} from './run-admission.js';
import { validateRunInputSize } from './run-limits.config.js';
import {
  type GuardrailCategory,
  RunBlockedError,
  blockedMessage,
  checkAgentInstructions,
  instructionIssueMessage,
} from './guardrails.js';
import {
  AgentRuntimeService,
  isPendingApproval,
} from './agent-runtime.service.js';
import { TelemetryService } from '../telemetry/telemetry.service.js';
import { chainTargetOf, liveStatusOf } from '../telemetry/telemetry.types.js';

/** Result of `POST /agents/:id/run`: the answer, or a run waiting for approval (spec 015). */
export type RunResult =
  | { output: string }
  | { runId: string; status: 'awaiting_approval'; plan: string };

const DEFAULT_MODEL = 'openai/gpt-4o-mini';
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Dedupes tool ids and rejects ids that are not in the tool registry. */
function normalizeTools(tools: string[] | undefined): string[] | undefined {
  if (tools === undefined) return undefined;
  const unique = [...new Set(tools)];
  const unknown = unique.filter((id) => !isKnownToolId(id));
  if (unknown.length > 0) {
    throw new BadRequestException({
      message: 'Invalid agent payload',
      errors: unknown.map((id) => ({
        path: 'tools',
        message: `Unknown tool: ${id}`,
      })),
    });
  }
  return unique;
}

/** `400` for instructions the platform guardrails refuse (spec 018, CA4); nothing is saved. */
function assertInstructionsAllowed(instructions: string): void {
  const issue = checkAgentInstructions(instructions);
  if (!issue) return;
  throw new BadRequestException({
    message: 'Invalid agent payload',
    errors: [{ path: 'instructions', message: instructionIssueMessage(issue) }],
  });
}

/** `422` for a run a guardrail blocked: generic text, never the rule or the content. */
function blockedResponse(error: RunBlockedError): UnprocessableEntityException {
  return new UnprocessableEntityException({
    message: blockedMessage(error),
    stage: error.stage,
  });
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === '23505'
  );
}

function normalizeName(name: string): string {
  return name.trim();
}

function validateCronExpressionOrThrow(expression: string): void {
  const result = validateCronExpression(expression);
  if (!result.valid) {
    throw new BadRequestException('Invalid cron expression');
  }
}

function buildTrigger(
  input: AgentTriggerInput | null | undefined,
  existing: AgentTrigger | null,
): { trigger: AgentTrigger | null; webhookToken: string | null } {
  if (input === undefined) {
    return {
      trigger: existing,
      webhookToken: existing?.webhook?.token ?? null,
    };
  }

  if (input === null) {
    return { trigger: null, webhookToken: null };
  }

  const trigger: AgentTrigger = {};

  if (input.webhook?.enabled) {
    trigger.webhook = {
      enabled: true,
      token: existing?.webhook?.token ?? randomUUID(),
    };
  }

  if (input.cron?.enabled) {
    validateCronExpressionOrThrow(input.cron.expression);
    trigger.cron = {
      enabled: true,
      expression: input.cron.expression.trim(),
      ...(input.cron.prompt?.trim()
        ? { prompt: input.cron.prompt.trim() }
        : {}),
    };
  }

  if (input.agent?.enabled) {
    trigger.agent = { enabled: true, agentId: input.agent.agentId.trim() };
  }

  if (!trigger.webhook && !trigger.cron && !trigger.agent) {
    return { trigger: null, webhookToken: null };
  }

  return { trigger, webhookToken: trigger.webhook?.token ?? null };
}

@Injectable()
export class AgentsService {
  constructor(
    private readonly agentsRepository: AgentsRepository,
    private readonly agentTriggerService: AgentTriggerService,
    private readonly agentRuntimeService: AgentRuntimeService,
    private readonly securityLog?: SecurityLog,
    private readonly runAdmission: RunAdmission = new RunAdmission(),
    @Optional() private readonly telemetry?: TelemetryService,
  ) {}

  /** Tells the live view an agent was created, changed or removed (spec 026, CA8). */
  private announce(
    record: AgentRecord,
    type: 'agent.created' | 'agent.updated',
  ): void {
    const body = {
      type,
      name: record.name,
      status: liveStatusOf(record.status),
      chainTargetId: chainTargetOf(record.trigger),
    } as const;
    this.telemetry?.publishAccount(record.ownerId, record.id, body);
    // The agent's own channel only needs to hear about changes.
    if (type === 'agent.updated') {
      this.telemetry?.publishAgent(record.ownerId, record.id, body);
    }
  }

  async create(accountId: string, payload: unknown): Promise<AgentResponse> {
    const parsed = createAgentSchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Invalid agent payload',
        errors: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    const data: CreateAgentInput = parsed.data;
    assertInstructionsAllowed(data.instructions);
    const name = normalizeName(data.name);
    const { trigger, webhookToken } = buildTrigger(data.trigger, null);
    const id = randomUUID();
    await this.assertChainTarget(accountId, id, trigger);
    const tools = normalizeTools(data.tools) ?? [];
    const executionMode = data.executionMode ?? 'single_shot';

    try {
      const record = await this.agentsRepository.create({
        id,
        ownerId: accountId,
        name,
        description: data.description?.trim() || null,
        instructions: data.instructions.trim(),
        trigger,
        webhookToken,
        model: data.model ?? process.env.MASTRA_MODEL ?? DEFAULT_MODEL,
        temperature: data.temperature ?? 1,
        status: data.status ?? 'draft',
        tools,
        executionMode,
        maxIterations: data.maxIterations ?? 5,
        requiresApproval: data.requiresApproval ?? false,
      });

      this.agentTriggerService.syncAgentTriggers(record);
      this.announce(record, 'agent.created');
      return toAgentResponse(record);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('Agent name already exists');
      }
      throw error;
    }
  }

  async findAll(accountId: string): Promise<AgentResponse[]> {
    const records = await this.agentsRepository.findAllByOwner(accountId);
    return records.map(toAgentResponse);
  }

  async findOne(accountId: string, id: string): Promise<AgentResponse> {
    const record = await this.getRecordOrThrow(accountId, id);
    return toAgentResponse(record);
  }

  async update(
    accountId: string,
    id: string,
    payload: unknown,
  ): Promise<AgentResponse> {
    const parsed = updateAgentSchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Invalid agent payload',
        errors: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    const existing = await this.getRecordOrThrow(accountId, id);
    const data: UpdateAgentInput = parsed.data;
    // Only when the request changes them, so an agent saved before this rule can still be edited otherwise.
    if (data.instructions !== undefined) {
      assertInstructionsAllowed(data.instructions);
    }

    const nextName =
      data.name !== undefined ? normalizeName(data.name) : existing.name;
    const nextDescription =
      data.description !== undefined
        ? data.description?.trim() || null
        : existing.description;
    const nextInstructions =
      data.instructions !== undefined
        ? data.instructions.trim()
        : existing.instructions;
    const { trigger, webhookToken } = buildTrigger(
      data.trigger,
      existing.trigger,
    );

    if (data.trigger !== undefined) {
      await this.assertChainTarget(accountId, id, trigger);
    }

    const nextTools = normalizeTools(data.tools) ?? existing.tools;
    const nextMode = data.executionMode ?? existing.executionMode;
    try {
      const updated = await this.agentsRepository.update(id, {
        name: nextName,
        description: nextDescription,
        instructions: nextInstructions,
        trigger,
        webhookToken,
        model: data.model ?? existing.model,
        temperature: data.temperature ?? existing.temperature,
        status: data.status ?? existing.status,
        tools: nextTools,
        executionMode: nextMode,
        maxIterations: data.maxIterations ?? existing.maxIterations,
        requiresApproval: data.requiresApproval ?? existing.requiresApproval,
      });

      if (!updated) {
        throw new NotFoundException('Agent not found');
      }

      this.agentTriggerService.syncAgentTriggers(updated);
      this.announce(updated, 'agent.updated');
      return toAgentResponse(updated);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('Agent name already exists');
      }
      throw error;
    }
  }

  /**
   * Validates a run payload (shape and the size limits of spec 017) before any
   * model call; `400` with the field errors otherwise.
   */
  parseRunPayload(payload: unknown) {
    const parsed = runAgentSchema.safeParse(payload);
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Invalid run payload',
        errors: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    // Too-large inputs never reach the model (spec 017, CA1).
    const sizeIssues = validateRunInputSize(
      parsed.data,
      this.runAdmission.limits,
    );
    if (sizeIssues.length > 0) {
      throw new BadRequestException({
        message: 'Invalid run payload',
        errors: sizeIssues,
      });
    }

    return parsed.data;
  }

  /** Active agents of the account, for the chat router (spec 040). Instructions stay server-side. */
  async findRoutable(
    accountId: string,
  ): Promise<{ id: string; name: string; description: string }[]> {
    const records = await this.agentsRepository.findAllByOwner(accountId);
    return records
      .filter((record) => record.status === 'active')
      .map((record) => ({
        id: record.id,
        name: record.name,
        description:
          record.description?.trim() ||
          record.instructions.trim().slice(0, 200),
      }));
  }

  /**
   * Records a chat prompt the input guardrails refused before any agent was
   * chosen (spec 040): account, stage and category only, never the content,
   * like `guardrail_blocked` of a blocked run (spec 018).
   */
  recordChatInputBlocked(accountId: string, category: GuardrailCategory): void {
    this.securityLog?.event('guardrail_blocked', {
      accountId,
      stage: 'input',
      category,
    });
  }

  /** Reserves a slot for one routing decision of the chat; a refusal is the generic `429` (spec 040, CA13). */
  admitRouting(accountId: string): RunLease {
    try {
      return this.runAdmission.acquire(accountKeyOf({ ownerId: accountId }));
    } catch (error) {
      if (!(error instanceof RunLimitError)) throw error;
      this.securityLog?.event('run_limit_exceeded', {
        accountId,
        reason: `${error.limit}:chat_routing`,
      });
      throw tooManyRuns();
    }
  }

  async run(
    accountId: string,
    id: string,
    payload: unknown,
    source: 'manual' | 'chat' = 'manual',
  ): Promise<RunResult> {
    const data = this.parseRunPayload(payload);
    const record = await this.getRecordOrThrow(accountId, id);
    if (record.status !== 'active') {
      throw new ConflictException('Only active agents can run');
    }

    const lease = this.acquireRunSlot(record, 'manual');
    try {
      const result = await this.agentRuntimeService.run(
        record,
        data.input,
        data.history ?? [],
        data.conversationId,
        source,
      );
      if (isPendingApproval(result)) {
        return {
          runId: result.runId,
          status: 'awaiting_approval',
          plan: result.plan,
        };
      }
      return { output: result };
    } catch (error) {
      if (error instanceof RunBlockedError) throw blockedResponse(error);
      // Details are logged by the runtime; never leak provider errors.
      throw new BadGatewayException('The agent run failed');
    } finally {
      // A run that parked in `awaiting_approval` is not running: it frees its slot.
      lease.release();
    }
  }

  /**
   * Reserves a run slot of the agent's account (spec 017, CA5). A refusal is a
   * generic `429` and a security log event with the limit and source only.
   */
  private acquireRunSlot(
    record: AgentRecord,
    source: 'manual' | 'approval',
  ): RunLease {
    try {
      // An approved plan resumes a run that was already counted when it started planning.
      return this.runAdmission.acquire(accountKeyOf(record), {
        countStart: source !== 'approval',
      });
    } catch (error) {
      if (!(error instanceof RunLimitError)) throw error;
      this.securityLog?.event('run_limit_exceeded', {
        ...(record.ownerId ? { accountId: record.ownerId } : {}),
        reason: `${error.limit}:${source}`,
      });
      throw tooManyRuns();
    }
  }

  /** Approves a run waiting for approval and executes it (spec 015). */
  async approveRun(
    accountId: string,
    id: string,
    runId: string,
  ): Promise<{ output: string }> {
    const record = await this.getRecordOrThrow(accountId, id);
    this.assertRunId(runId);
    // Taken before the run is claimed, so a refusal leaves it awaiting approval.
    const lease = this.acquireRunSlot(record, 'approval');
    try {
      return {
        output: await this.agentRuntimeService.approve(
          record,
          runId,
          accountId,
        ),
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof RunBlockedError) throw blockedResponse(error);
      // Details are logged by the runtime; never leak provider errors.
      throw new BadGatewayException('The agent run failed');
    } finally {
      lease.release();
    }
  }

  /** Rejects a run waiting for approval; nothing is executed (spec 015). */
  async rejectRun(
    accountId: string,
    id: string,
    runId: string,
    payload: unknown,
  ): Promise<{ status: 'rejected' }> {
    const parsed = rejectRunSchema.safeParse(payload ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        message: 'Invalid reject payload',
        errors: parsed.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }
    const record = await this.getRecordOrThrow(accountId, id);
    this.assertRunId(runId);
    await this.agentRuntimeService.reject(
      record,
      runId,
      accountId,
      parsed.data.reason,
    );
    return { status: 'rejected' };
  }

  private assertRunId(runId: string): void {
    if (!UUID_REGEX.test(runId)) {
      throw new NotFoundException('Run not found');
    }
  }

  async remove(accountId: string, id: string): Promise<void> {
    await this.getRecordOrThrow(accountId, id);
    const deleted = await this.agentsRepository.delete(id);
    if (!deleted) {
      throw new NotFoundException('Agent not found');
    }

    this.agentTriggerService.removeAgentTriggers(id);
    const removed = { type: 'agent.removed' } as const;
    this.telemetry?.publishAccount(accountId, id, removed);
    this.telemetry?.publishAgent(accountId, id, removed);
  }

  async findByWebhookToken(token: string): Promise<AgentRecord | null> {
    return this.agentsRepository.findByWebhookToken(token);
  }

  /** Validates the Agent trigger target: exists, same account, active, not self, no cycle (spec 005). */
  private async assertChainTarget(
    accountId: string,
    selfId: string,
    trigger: AgentTrigger | null,
  ): Promise<void> {
    const config = trigger?.agent;
    if (!config?.enabled) return;
    const fail = (message: string): never => {
      throw new BadRequestException({
        message: 'Invalid agent payload',
        errors: [{ path: 'trigger.agent.agentId', message }],
      });
    };

    if (config.agentId === selfId) fail('An agent cannot trigger itself');
    const target = this.isUuid(config.agentId)
      ? await this.agentsRepository.findById(config.agentId)
      : null;
    // An agent of another account is reported exactly like a missing one.
    if (!target || target.ownerId !== accountId) {
      return fail('Target agent not found');
    }
    if (target.status !== 'active') fail('Target agent must be active');

    const visited = new Set<string>([target.id]);
    let current: AgentRecord | null = target;
    while (current?.trigger?.agent?.enabled) {
      const nextId: string = current.trigger.agent.agentId;
      if (nextId === selfId) fail('This trigger would create a cycle');
      if (visited.has(nextId)) break;
      visited.add(nextId);
      current = await this.agentsRepository.findById(nextId);
    }
  }

  private isUuid(id: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      id,
    );
  }

  /** The agent of this account; an agent of another account is "not found" (spec 016, CA8). */
  private async getRecordOrThrow(
    accountId: string,
    id: string,
  ): Promise<AgentRecord> {
    this.assertUuid(id);
    const record = await this.agentsRepository.findById(id);
    if (!record) {
      throw new NotFoundException('Agent not found');
    }
    if (record.ownerId !== accountId) {
      this.securityLog?.event('cross_account_access', { accountId });
      throw new NotFoundException('Agent not found');
    }
    return record;
  }

  private assertUuid(id: string): void {
    if (!UUID_REGEX.test(id)) {
      throw new NotFoundException('Agent not found');
    }
  }
}
