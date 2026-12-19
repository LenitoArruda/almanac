export type MemoryCategory = 'preference' | 'pattern' | 'fact' | 'decision';
export type MemoryOrigin = 'user' | 'agent' | 'pattern';

export type Memory = {
  id: string;
  category: MemoryCategory;
  content: string;
  origin: MemoryOrigin;
  createdAt: string;
  updatedAt: string;
};

export type AuditKind =
  | 'sql_read'
  | 'sql_write'
  | 'sql_ddl'
  | 'knowledge_save'
  | 'knowledge_search'
  | 'knowledge_forget'
  | 'web_search'
  | 'web_fetch'
  | 'memory_save'
  | 'memory_update'
  | 'memory_delete'
  | 'voice_transcribe'
  | 'voice_speak'
  | 'blocked';

export type AuditOutcome = 'ok' | 'denied' | 'error';

export type AuditEntry = {
  id: string;
  kind: AuditKind;
  outcome: AuditOutcome;
  summary: string;
  createdAt: string;
};

export type ChunkRecord = {
  id: string;
  title: string;
  source: string;
  position: number;
  text: string;
  createdAt: string;
};

/** Persistence port of the Personal AI's own data; every call is scoped to one account. */
export interface PersonalAiStore {
  listMemories(accountId: string): Promise<Memory[]>;
  addMemory(
    accountId: string,
    input: { category: MemoryCategory; content: string; origin: MemoryOrigin },
  ): Promise<Memory>;
  updateMemory(
    accountId: string,
    id: string,
    content: string,
  ): Promise<Memory | null>;
  deleteMemory(accountId: string, id: string): Promise<boolean>;

  addChunks(
    accountId: string,
    chunks: { title: string; source: string; position: number; text: string }[],
  ): Promise<ChunkRecord[]>;
  listChunks(accountId: string): Promise<ChunkRecord[]>;
  /** Deletes the chunks of a title (case-insensitive); returns the removed ids. */
  deleteChunksByTitle(accountId: string, title: string): Promise<string[]>;
  searchChunksByText(
    accountId: string,
    query: string,
    limit: number,
  ): Promise<ChunkRecord[]>;

  addAudit(
    accountId: string,
    entry: { kind: AuditKind; outcome: AuditOutcome; summary: string },
  ): Promise<void>;
  listAudit(accountId: string, limit: number): Promise<AuditEntry[]>;

  /** Adds one to the counter of a kind of request and returns the new count. */
  bumpSignal(accountId: string, label: string): Promise<number>;
}

export const PERSONAL_AI_STORE = Symbol('PERSONAL_AI_STORE');

export type ModelMessage = { role: 'user' | 'assistant'; content: string };

export type ModelReply = {
  text: string;
  usage?: {
    inputTokens?: number | null;
    outputTokens?: number | null;
    totalTokens?: number | null;
  };
};

/** The language model, behind a port so the loop can be tested without a provider. */
export interface PersonalAiModel {
  complete(request: {
    system: string;
    messages: ModelMessage[];
    signal?: AbortSignal;
    maxOutputTokens: number;
  }): Promise<ModelReply>;
}

export const PERSONAL_AI_MODEL = Symbol('PERSONAL_AI_MODEL');

export type PersonalAiErrorCode =
  | 'invalid_request'
  | 'blocked'
  | 'rate_limited'
  | 'unavailable'
  | 'run_failed'
  | 'no_speech'
  | 'audio_too_large'
  | 'audio_invalid';

/** A failure with a generic, user-safe message (never SQL, stack, credentials or paths). */
export class PersonalAiError extends Error {
  constructor(
    readonly code: PersonalAiErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'PersonalAiError';
  }
}

export type PersonalAiEvent =
  | { type: 'thinking' }
  | { type: 'chunk'; text: string }
  | { type: 'error'; code: PersonalAiErrorCode; message: string }
  | { type: 'done' };

export type ConversationTurn = { role: 'user' | 'assistant'; content: string };

export type VoiceReply = {
  transcript: string;
  text: string;
  /** Base64 of the spoken answer; null when the speech could not be generated (the text is still delivered). */
  audio: string | null;
  mime: string | null;
};
