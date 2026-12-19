import {
  type INestApplication,
  type Type,
  RequestMethod,
} from '@nestjs/common';
import {
  METHOD_METADATA,
  MODULE_METADATA,
  PATH_METADATA,
} from '@nestjs/common/constants.js';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { SchedulerRegistry } from '@nestjs/schedule';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { AppService } from '../src/app.service.js';
import { buildCorsOptions } from '../src/cors.js';
import { AgentRuntimeService } from '../src/modules/agents/agent-runtime.service.js';
import { AgentRunsRepository } from '../src/modules/agents/agent-runs.repository.js';
import { AgentTriggerService } from '../src/modules/agents/agent-trigger.service.js';
import { InMemoryAgentRuns } from '../src/modules/agents/agent-runs.store.fake.js';
import {
  RUN_ADMISSION_OPTIONS,
  RunAdmission,
} from '../src/modules/agents/run-admission.js';
import { AgentMemoryRepository } from '../src/modules/agents/agent-memory.repository.js';
import { AgentMemoryService } from '../src/modules/agents/agent-memory.service.js';
import { AgentsRepository } from '../src/modules/agents/agents.repository.js';
import { AgentsService } from '../src/modules/agents/agents.service.js';
import type { AgentRecord } from '../src/modules/agents/agent.types.js';
import { FakeMemoryStore } from '../src/modules/agents/memory-store.fake.js';
import { AccountDirectory } from '../src/modules/auth/account-directory.js';
import { InMemoryAccountsStore } from '../src/modules/auth/accounts.store.fake.js';
import { ApiKeysService } from '../src/modules/auth/api-keys.service.js';
import { InMemoryApiKeysStore } from '../src/modules/auth/api-keys.store.fake.js';
import { API_KEYS_STORE } from '../src/modules/auth/api-keys.types.js';
import {
  AUTH_CONFIG,
  readAuthConfig,
} from '../src/modules/auth/auth.config.js';
import { AuthGuard } from '../src/modules/auth/auth.guard.js';
import { AUTH_CLOCK, AuthService } from '../src/modules/auth/auth.service.js';
import { ACCOUNTS_STORE } from '../src/modules/auth/auth.types.js';
import { IS_PUBLIC_KEY } from '../src/modules/auth/decorators.js';
import { SecurityLog } from '../src/modules/auth/security-log.js';
import { CacheService } from '../src/modules/cache/cache.service.js';
import { makeCache } from '../src/modules/cache/cache.fakes.js';
import { McpService } from '../src/modules/mcp/mcp.service.js';
import { ChatService } from '../src/modules/chat/chat.service.js';
import { JevAgentRouter } from '../src/modules/chat/agent-router.js';
import { AGENT_ROUTER } from '../src/modules/chat/chat.types.js';
import { TelemetrySnapshotService } from '../src/modules/telemetry/telemetry-snapshot.service.js';
import { TelemetryService } from '../src/modules/telemetry/telemetry.service.js';
import { readRagConfig } from '../src/modules/rag/rag.config.js';
import { FakeEmbedder, FakeVectorStore } from '../src/modules/rag/rag.fakes.js';
import { RagService } from '../src/modules/rag/rag.service.js';
import { AuditService } from '../src/modules/personal-ai/audit.service.js';
import { MemoryService } from '../src/modules/personal-ai/memory.service.js';
import { PERSONAL_AI_CONFIG } from '../src/modules/personal-ai/personal-ai.config.js';
import { PersonalAiGuard } from '../src/modules/personal-ai/personal-ai.guard.js';
import { PersonalAiService } from '../src/modules/personal-ai/personal-ai.service.js';
import { buildPersonalAi } from '../src/modules/personal-ai/personal-ai.testing.js';

export const WEB_ORIGIN = 'http://localhost:5173';
export const PASSWORD = 'a-long-enough-password';
const MINUTE = 60_000;

/** Controllers declared by the real application modules, found by walking AppModule. */
export function discoverControllers(root: Type = AppModule): Type[] {
  const found = new Set<Type>();
  const visited = new Set<unknown>();

  const visit = (entry: unknown): void => {
    const moduleClass = (
      typeof entry === 'function' ? entry : (entry as { module?: Type })?.module
    ) as Type | undefined;
    if (!moduleClass || visited.has(entry)) return;
    visited.add(entry);
    const dynamic = typeof entry === 'function' ? {} : (entry as object);
    const read = (key: string): unknown[] => [
      ...((Reflect.getMetadata(key, moduleClass) as unknown[] | undefined) ??
        []),
      ...(((dynamic as Record<string, unknown[]>)[key] as unknown[]) ?? []),
    ];
    for (const controller of read(MODULE_METADATA.CONTROLLERS)) {
      found.add(controller as Type);
    }
    for (const imported of read(MODULE_METADATA.IMPORTS)) visit(imported);
  };

  visit(root);
  return [...found];
}

export type RouteEntry = {
  method: string;
  /** The path as the router sees it, e.g. `/agents/:id`. */
  path: string;
  controller: string;
  handler: string;
  isPublic: boolean;
};

const METHOD_NAMES: Record<number, string> = {
  [RequestMethod.GET]: 'GET',
  [RequestMethod.POST]: 'POST',
  [RequestMethod.PUT]: 'PUT',
  [RequestMethod.DELETE]: 'DELETE',
  [RequestMethod.PATCH]: 'PATCH',
  [RequestMethod.ALL]: 'ALL',
  [RequestMethod.OPTIONS]: 'OPTIONS',
  [RequestMethod.HEAD]: 'HEAD',
};

function joinPath(...parts: string[]): string {
  const joined = parts
    .map((part) => part.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/');
  return `/${joined}`;
}

/** Every HTTP route of the given controllers, read from the decorators. */
export function listRoutes(controllers: Type[]): RouteEntry[] {
  const routes: RouteEntry[] = [];
  for (const controller of controllers) {
    const prefix = (Reflect.getMetadata(PATH_METADATA, controller) ??
      '') as string;
    const classPublic = Boolean(Reflect.getMetadata(IS_PUBLIC_KEY, controller));
    const proto = controller.prototype as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      const handler = proto[name];
      if (name === 'constructor' || typeof handler !== 'function') continue;
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as
        number | undefined;
      if (method === undefined) continue;
      const path = (Reflect.getMetadata(PATH_METADATA, handler) ??
        '') as string;
      routes.push({
        method: METHOD_NAMES[method] ?? String(method),
        path: joinPath(prefix, path),
        controller: controller.name,
        handler: name,
        isPublic:
          classPublic || Boolean(Reflect.getMetadata(IS_PUBLIC_KEY, handler)),
      });
    }
  }
  return routes;
}

/** In-memory agents table with the repository's behavior that the evals rely on. */
class InMemoryAgentsRepository {
  readonly agents = new Map<string, AgentRecord>();

  /** Names are unique per account, like the real table (spec 016); same error code as PostgreSQL. */
  private assertNameFree(
    ownerId: string | null,
    name: string,
    exceptId: string | null,
  ): void {
    for (const agent of this.agents.values()) {
      if (
        agent.id !== exceptId &&
        agent.ownerId === ownerId &&
        agent.name === name
      ) {
        throw Object.assign(new Error('duplicate key'), { code: '23505' });
      }
    }
  }

  create(
    input: Omit<AgentRecord, 'createdAt' | 'updatedAt'> & {
      webhookToken: string | null;
    },
  ): Promise<AgentRecord> {
    const { webhookToken: _token, ...fields } = input;
    void _token;
    this.assertNameFree(fields.ownerId, fields.name, null);
    const now = new Date();
    const record: AgentRecord = { ...fields, createdAt: now, updatedAt: now };
    this.agents.set(record.id, record);
    return Promise.resolve(record);
  }
  findAllByOwner(ownerId: string): Promise<AgentRecord[]> {
    return Promise.resolve(
      [...this.agents.values()].filter((agent) => agent.ownerId === ownerId),
    );
  }
  findAll(): Promise<AgentRecord[]> {
    return Promise.resolve([...this.agents.values()]);
  }
  findById(id: string): Promise<AgentRecord | null> {
    return Promise.resolve(this.agents.get(id) ?? null);
  }
  findByWebhookToken(token: string): Promise<AgentRecord | null> {
    return Promise.resolve(
      [...this.agents.values()].find(
        (agent) => agent.trigger?.webhook?.token === token,
      ) ?? null,
    );
  }
  update(
    id: string,
    input: Partial<AgentRecord> & { webhookToken?: string | null },
  ): Promise<AgentRecord | null> {
    const existing = this.agents.get(id);
    if (!existing) return Promise.resolve(null);
    const { webhookToken: _token, ...fields } = input;
    void _token;
    if (fields.name !== undefined) {
      this.assertNameFree(existing.ownerId, fields.name, id);
    }
    const updated = { ...existing, ...fields, updatedAt: new Date() };
    this.agents.set(id, updated);
    return Promise.resolve(updated);
  }
  delete(id: string): Promise<AgentRecord | null> {
    const existing = this.agents.get(id) ?? null;
    this.agents.delete(id);
    return Promise.resolve(existing);
  }
}

/** The agent runtime without a model: records what it was asked to do. */
export class RuntimeStub {
  readonly runs: { agentId: string; ownerId: string | null; input: string }[] =
    [];
  readonly invocations: { agentId: string; ownerId: string | null }[] = [];
  readonly decisions: {
    kind: 'approve' | 'reject';
    agentId: string;
    decidedBy: string;
  }[] = [];
  /** When set, runs and webhook invocations stay in progress until `finishAll()`. */
  hold = false;
  /** When set, manual runs answer like an agent that waits for plan approval (spec 015). */
  parkForApproval = false;
  private readonly waiting: (() => void)[] = [];

  /** Ends every run held by `hold`. */
  finishAll(): void {
    this.waiting.splice(0).forEach((done) => done());
  }
  get held(): number {
    return this.waiting.length;
  }
  private maybeHold(): Promise<void> {
    if (!this.hold) return Promise.resolve();
    return new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  async run(
    agent: AgentRecord,
    input: string,
  ): Promise<string | { pending: true; runId: string; plan: string }> {
    this.runs.push({ agentId: agent.id, ownerId: agent.ownerId, input });
    await this.maybeHold();
    if (this.parkForApproval) {
      return {
        pending: true,
        runId: '22222222-2222-4222-8222-222222222222',
        plan: '1. Do it',
      };
    }
    return 'ok';
  }
  async invoke(agent: AgentRecord): Promise<void> {
    this.invocations.push({ agentId: agent.id, ownerId: agent.ownerId });
    await this.maybeHold();
  }
  approve(agent: AgentRecord, _runId: string, decidedBy: string) {
    this.decisions.push({ kind: 'approve', agentId: agent.id, decidedBy });
    return Promise.resolve('approved');
  }
  reject(agent: AgentRecord, _runId: string, decidedBy: string) {
    this.decisions.push({ kind: 'reject', agentId: agent.id, decidedBy });
    return Promise.resolve();
  }
}

export type EvalApp = {
  app: INestApplication<App>;
  http: () => App;
  /** Moves the clock the auth service sees (sessions and lockouts), without waiting. */
  advance(ms: number): void;
  runtime: RuntimeStub;
  /** The run history, when the app was built with the real runtime (`realRuntime`). */
  runs: InMemoryAgentRuns;
  agents: InMemoryAgentsRepository;
  vectors: FakeVectorStore;
  cache: ReturnType<typeof makeCache>;
  rag: RagService;
  /** The long-term memory facts, shared by the memory endpoint and the runtime. */
  memory: FakeMemoryStore;
  /** The cron jobs registered by the real trigger service (`realTriggers`). */
  scheduler: SchedulerRegistry;
  accounts: InMemoryAccountsStore;
  apiKeys: InMemoryApiKeysStore;
  /** The live telemetry bus (spec 026); the real runtime and the agents service publish to it. */
  telemetry: TelemetryService;
  /** The security events written during the test (spec 017 adds run limits, spec 018 guardrail blocks). */
  securityEvents: { type: string; fields: unknown }[];
  controllers: Type[];
  routes: RouteEntry[];
  /** The Personal AI (spec 042) with in-memory stores and a scripted model. */
  personalAi: ReturnType<typeof buildPersonalAi>;
  /** A provider of the booted app (e.g. the real runtime). */
  get<T>(token: Type<T>): T;
  close(): Promise<void>;
};

/**
 * Boots the real controllers of the application behind the real global guard,
 * with every store replaced by an in-memory one.
 */
export async function createEvalApp(
  options: {
    /** Environment the run limits are read from (spec 017); empty means the defaults. */
    env?: NodeJS.ProcessEnv;
    /**
     * Use the real `AgentRuntimeService` (the model must be mocked by the eval
     * with `vi.mock('@mastra/core/agent')`) instead of the stub, so limits that
     * live in the runtime (tokens, time) can be exercised through HTTP.
     */
    realRuntime?: boolean;
    /** With `realRuntime`, give the runtime the in-memory response cache (spec 014). Off by default. */
    cache?: boolean;
    /** With `realRuntime`, give the runtime the in-memory RAG so `rag.*` tools work (spec 013). Off by default. */
    rag?: boolean;
    /**
     * Use the real `AgentTriggerService` (cron registration) instead of the
     * stub. The clock never starts a job: evals fire them by hand.
     */
    realTriggers?: boolean;
    /** Environment the auth config is read from (spec 025: key limits). */
    authEnv?: NodeJS.ProcessEnv;
    /** E-mails (or ids) authorized to use the Personal AI (spec 042); none by default = feature off. */
    personalAiAccounts?: string[];
  } = {},
): Promise<EvalApp> {
  let now = Date.parse('2026-01-01T00:00:00.000Z');
  const clock = () => now;
  const controllers = discoverControllers();
  const accounts = new InMemoryAccountsStore(clock);
  const apiKeys = new InMemoryApiKeysStore(accounts);
  const agents = new InMemoryAgentsRepository();
  const runtime = new RuntimeStub();
  const runs = new InMemoryAgentRuns();
  const vectors = new FakeVectorStore();
  const cache = makeCache();
  const memory = new FakeMemoryStore();
  const scheduler = new SchedulerRegistry();
  const telemetry = new TelemetryService();
  const personalAi = buildPersonalAi({
    accounts: (options.personalAiAccounts ?? []).map((a) => a.toLowerCase()),
  });
  const ragService = new RagService(
    readRagConfig({}),
    vectors,
    new FakeEmbedder(),
    cache.cache,
  );

  // A first account adopts the agents created before accounts existed.
  accounts.onFirstAccount = (accountId) => {
    for (const [id, agent] of agents.agents) {
      if (agent.ownerId === null)
        agents.agents.set(id, { ...agent, ownerId: accountId });
    }
  };

  const securityEvents: { type: string; fields: unknown }[] = [];

  const moduleRef = await Test.createTestingModule({
    controllers,
    providers: [
      AppService,
      {
        provide: AUTH_CONFIG,
        useValue: readAuthConfig({ WEB_ORIGIN, ...options.authEnv }),
      },
      { provide: AUTH_CLOCK, useValue: clock },
      { provide: ACCOUNTS_STORE, useValue: accounts },
      { provide: API_KEYS_STORE, useValue: apiKeys },
      ApiKeysService,
      {
        provide: SecurityLog,
        useValue: {
          event: (type: string, fields: unknown) =>
            securityEvents.push({ type, fields }),
        },
      },
      {
        provide: RUN_ADMISSION_OPTIONS,
        useValue: { env: options.env ?? {}, now: clock },
      },
      RunAdmission,
      AuthService,
      AccountDirectory,
      { provide: APP_GUARD, useClass: AuthGuard },
      AgentsService,
      McpService,
      ChatService,
      JevAgentRouter,
      { provide: AGENT_ROUTER, useExisting: JevAgentRouter },
      { provide: TelemetryService, useValue: telemetry },
      TelemetrySnapshotService,
      { provide: AgentsRepository, useValue: agents },
      {
        provide: AgentRunsRepository,
        useValue: options.realRuntime
          ? runs
          : {
              findByAgent: () => Promise.resolve([]),
              findLiveRuns: () => Promise.resolve([]),
            },
      },
      options.realRuntime
        ? {
            provide: AgentRuntimeService,
            useFactory: (
              admission: RunAdmission,
              securityLog: SecurityLog,
              directory: AccountDirectory,
            ) =>
              new AgentRuntimeService(
                runs as never,
                agents as never,
                new AgentMemoryService(memory as never),
                options.rag ? ragService : undefined,
                options.cache ? cache.cache : undefined,
                directory,
                admission,
                securityLog,
                undefined,
                telemetry,
              ),
            inject: [RunAdmission, SecurityLog, AccountDirectory],
          }
        : { provide: AgentRuntimeService, useValue: runtime },
      options.realTriggers
        ? AgentTriggerService
        : {
            provide: AgentTriggerService,
            useValue: {
              syncAgentTriggers: () => undefined,
              removeAgentTriggers: () => undefined,
            },
          },
      {
        provide: SchedulerRegistry,
        useValue: options.realTriggers ? scheduler : {},
      },
      { provide: AgentMemoryRepository, useValue: memory },
      AgentMemoryService,
      { provide: CacheService, useValue: cache.cache },
      { provide: RagService, useValue: ragService },
      { provide: PERSONAL_AI_CONFIG, useValue: personalAi.config },
      { provide: PersonalAiService, useValue: personalAi.service },
      { provide: MemoryService, useValue: personalAi.memory },
      { provide: AuditService, useValue: personalAi.audit },
      PersonalAiGuard,
    ],
  }).compile();

  const app = moduleRef.createNestApplication<INestApplication<App>>();
  // Same CORS setup as main.ts, so the preflight can be checked too.
  const cors = buildCorsOptions(WEB_ORIGIN);
  if (cors) app.enableCors(cors);
  await app.init();

  return {
    app,
    http: () => app.getHttpServer(),
    advance: (ms) => {
      now += ms;
    },
    runtime,
    runs,
    agents,
    vectors,
    cache,
    rag: ragService,
    memory,
    scheduler,
    accounts,
    apiKeys,
    telemetry,
    securityEvents,
    controllers,
    personalAi,
    routes: listRoutes(controllers),
    get: (token) => moduleRef.get(token, { strict: false }),
    close: async () => {
      // A cron job left running would keep a timer alive after the eval.
      for (const job of scheduler.getCronJobs().values()) void job.stop();
      await app.close();
    },
  };
}

/** Creates an account and signs in; returns the session cookie. */
export async function signUpAndLogin(
  env: EvalApp,
  email: string,
  password = PASSWORD,
): Promise<{ cookie: string; id: string }> {
  const created = await request(env.http())
    .post('/auth/signup')
    .send({ email, password })
    .expect(201);
  const login = await request(env.http())
    .post('/auth/login')
    .send({ email, password })
    .expect(200);
  const header = login.headers['set-cookie'];
  const raw = Array.isArray(header) ? header[0] : header;
  return {
    cookie: (raw ?? '').split(';')[0] ?? '',
    id: (created.body as { id: string }).id,
  };
}

/** Creates an API key (spec 025) with the account's session; returns the full key. */
export async function createApiKey(
  env: EvalApp,
  account: { cookie: string },
  name = 'eval key',
): Promise<{ key: string; id: string }> {
  const created = await request(env.http())
    .post('/api-keys')
    .set('Cookie', account.cookie)
    .send({ name })
    .expect(201);
  const body = created.body as { key: string; id: string };
  return { key: body.key, id: body.id };
}

export const MINUTES = MINUTE;
