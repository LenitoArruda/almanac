import { RunAdmission } from '../agents/run-admission.js';
import { FakeEmbedder, FakeVectorStore } from '../rag/rag.fakes.js';
import { AuditService } from './audit.service.js';
import { KnowledgeService } from './knowledge.service.js';
import { MemoryService } from './memory.service.js';
import { PersonalAiAgent } from './personal-ai.agent.js';
import {
  readPersonalAiConfig,
  type PersonalAiConfig,
} from './personal-ai.config.js';
import { PersonalAiService } from './personal-ai.service.js';
import { FakePersonalAiStore } from './personal-ai.store.fake.js';
import { PersonalAiTools } from './personal-ai.tools.js';
import type {
  ModelReply,
  PersonalAiModel,
  ModelMessage,
} from './personal-ai.types.js';
import type { VoiceService } from './voice.service.js';
import { WebTools } from './web-tools.js';
import type { SqlKind, SqlResult, WorkspaceDb } from './workspace-db.js';

export const ACCOUNT_A = '11111111-2222-3333-4444-555555555555';
export const ACCOUNT_B = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

/** A model that replies from a queue and records every request. */
export class ScriptedModel implements PersonalAiModel {
  replies: (string | Error)[] = [];
  calls: { system: string; messages: ModelMessage[] }[] = [];
  /** Reply used for the learning step (it has its own system prompt). */
  learning: string | Error = '{"memories":[],"requestLabel":null}';

  complete(
    request: Parameters<PersonalAiModel['complete']>[0],
  ): Promise<ModelReply> {
    this.calls.push({
      system: request.system,
      messages: [...request.messages],
    });
    const isLearning = request.system.startsWith(
      'You decide what a private assistant',
    );
    const next = isLearning ? this.learning : this.replies.shift();
    if (next === undefined)
      return Promise.reject(new Error('no scripted reply left'));
    if (next instanceof Error) return Promise.reject(next);
    return Promise.resolve({
      text: next,
      usage: { inputTokens: 10, outputTokens: 5 },
    });
  }
}

export const answer = (text: string) =>
  JSON.stringify({ action: 'answer', text });
export const tool = (name: string, input: unknown) =>
  JSON.stringify({ action: 'tool', tool: name, input });

export class FakeWorkspaceDb implements WorkspaceDb {
  on = true;
  runs: { accountId: string; sql: string; kind: SqlKind }[] = [];
  result: SqlResult = { rows: [], rowCount: 0, truncated: false };
  error: Error | null = null;
  available() {
    return this.on;
  }
  run(accountId: string, sql: string, kind: SqlKind) {
    this.runs.push({ accountId, sql, kind });
    return this.error
      ? Promise.reject(this.error)
      : Promise.resolve(this.result);
  }
}

export class FakeVoice implements VoiceService {
  transcript: string | Error = 'what is the status of my agents';
  speech: Error | null = null;
  spoken: string[] = [];
  transcribe() {
    return this.transcript instanceof Error
      ? Promise.reject(this.transcript)
      : Promise.resolve(this.transcript);
  }
  synthesize(text: string) {
    this.spoken.push(text);
    return this.speech
      ? Promise.reject(this.speech)
      : Promise.resolve({
          audio: Buffer.from('mp3-bytes'),
          mime: 'audio/mpeg',
        });
  }
}

export function buildPersonalAi(overrides: Partial<PersonalAiConfig> = {}) {
  const config = { ...readPersonalAiConfig({}), ...overrides };
  const store = new FakePersonalAiStore();
  const model = new ScriptedModel();
  const db = new FakeWorkspaceDb();
  const voice = new FakeVoice();
  const vectors = new FakeVectorStore();
  const embedder = new FakeEmbedder();
  const web = new WebTools({ maxBytes: 10_000, timeoutMs: 1000 }, () =>
    Promise.reject(new Error('offline')),
  );
  const audit = new AuditService(store);
  const memory = new MemoryService(store, config, audit);
  const knowledge = new KnowledgeService(store, vectors, embedder, audit);
  const tools = new PersonalAiTools(db, web, memory, knowledge, audit);
  const agent = new PersonalAiAgent(model, config, tools, memory);
  const admission = new RunAdmission();
  const service = new PersonalAiService(
    agent,
    memory,
    audit,
    admission,
    model,
    store,
    voice,
    config,
  );
  return {
    config,
    store,
    model,
    db,
    voice,
    vectors,
    embedder,
    web,
    audit,
    memory,
    knowledge,
    tools,
    agent,
    service,
    admission,
  };
}
