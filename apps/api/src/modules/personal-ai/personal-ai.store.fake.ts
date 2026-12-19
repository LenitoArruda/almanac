import { randomUUID } from 'node:crypto';
import type {
  AuditEntry,
  AuditKind,
  AuditOutcome,
  ChunkRecord,
  Memory,
  MemoryCategory,
  MemoryOrigin,
  PersonalAiStore,
} from './personal-ai.types.js';

/** In-memory store for tests and evals; same contract as the PostgreSQL one. */
export class FakePersonalAiStore implements PersonalAiStore {
  memories = new Map<string, (Memory & { accountId: string })[]>();
  chunks: (ChunkRecord & { accountId: string })[] = [];
  audit: (AuditEntry & { accountId: string })[] = [];
  signals = new Map<string, number>();

  private mems(accountId: string) {
    let list = this.memories.get(accountId);
    if (!list) {
      list = [];
      this.memories.set(accountId, list);
    }
    return list;
  }

  listMemories(accountId: string): Promise<Memory[]> {
    return Promise.resolve(
      [...this.mems(accountId)]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map(({ accountId: _a, ...memory }) => memory),
    );
  }
  addMemory(
    accountId: string,
    input: { category: MemoryCategory; content: string; origin: MemoryOrigin },
  ): Promise<Memory> {
    const now = new Date().toISOString();
    const memory = {
      id: randomUUID(),
      accountId,
      ...input,
      createdAt: now,
      updatedAt: now,
    };
    this.mems(accountId).push(memory);
    const { accountId: _a, ...rest } = memory;
    return Promise.resolve(rest);
  }
  updateMemory(accountId: string, id: string, content: string) {
    const found = this.mems(accountId).find((m) => m.id === id);
    if (!found) return Promise.resolve(null);
    found.content = content;
    found.updatedAt = new Date().toISOString();
    const { accountId: _a, ...rest } = found;
    return Promise.resolve(rest);
  }
  deleteMemory(accountId: string, id: string) {
    const list = this.mems(accountId);
    const index = list.findIndex((m) => m.id === id);
    if (index < 0) return Promise.resolve(false);
    list.splice(index, 1);
    return Promise.resolve(true);
  }
  addChunks(
    accountId: string,
    chunks: { title: string; source: string; position: number; text: string }[],
  ) {
    const created = chunks.map((chunk) => ({
      id: randomUUID(),
      accountId,
      ...chunk,
      createdAt: new Date().toISOString(),
    }));
    this.chunks.push(...created);
    return Promise.resolve(created.map(({ accountId: _a, ...rest }) => rest));
  }
  listChunks(accountId: string) {
    return Promise.resolve(
      this.chunks
        .filter((c) => c.accountId === accountId)
        .map(({ accountId: _a, ...rest }) => rest),
    );
  }
  deleteChunksByTitle(accountId: string, title: string) {
    const gone = this.chunks.filter(
      (c) =>
        c.accountId === accountId &&
        c.title.toLowerCase() === title.toLowerCase(),
    );
    this.chunks = this.chunks.filter((c) => !gone.includes(c));
    return Promise.resolve(gone.map((c) => c.id));
  }
  searchChunksByText(accountId: string, query: string, limit: number) {
    const words = query
      .toLowerCase()
      .split(/\W+/)
      .filter((w) => w.length > 2);
    return Promise.resolve(
      this.chunks
        .filter((c) => c.accountId === accountId)
        .map((c) => ({
          c,
          score: words.filter((w) => c.text.toLowerCase().includes(w)).length,
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map(({ c: { accountId: _a, ...rest } }) => rest),
    );
  }
  addAudit(
    accountId: string,
    entry: { kind: AuditKind; outcome: AuditOutcome; summary: string },
  ) {
    this.audit.unshift({
      id: randomUUID(),
      accountId,
      ...entry,
      createdAt: new Date().toISOString(),
    });
    return Promise.resolve();
  }
  listAudit(accountId: string, limit: number) {
    return Promise.resolve(
      this.audit
        .filter((a) => a.accountId === accountId)
        .slice(0, limit)
        .map(({ accountId: _a, ...rest }) => rest),
    );
  }
  bumpSignal(accountId: string, label: string) {
    const key = `${accountId}:${label}`;
    const next = (this.signals.get(key) ?? 0) + 1;
    this.signals.set(key, next);
    return Promise.resolve(next);
  }
}
