import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Embedder } from '../rag/embeddings.js';
import { chunkText } from '../rag/chunker.js';
import { RAG_EMBEDDER, RAG_STORE } from '../rag/rag.service.js';
import type { VectorRecord, VectorStore } from '../rag/vector-store.js';
import { AuditService } from './audit.service.js';
import {
  PERSONAL_AI_STORE,
  type ChunkRecord,
  type PersonalAiStore,
} from './personal-ai.types.js';

export type KnowledgeHit = {
  title: string;
  text: string;
  score: number | null;
};
export type KnowledgeSearch = { hits: KnowledgeHit[]; degraded: boolean };

const MAX_TEXT_CHARS = 50_000;
const REINDEX_BATCH = 50;

export const vectorNamespace = (accountId: string) => `pai:${accountId}`;
const vectorId = (chunkId: string) => `pai:${chunkId}`;

/**
 * Knowledge in chunks (spec 042): PostgreSQL is the durable source and the
 * vector database is the search index, rebuilt from PostgreSQL when it has
 * lost the data (the local one is volatile, spec 013, CA12).
 */
@Injectable()
export class KnowledgeService {
  private readonly logger = new Logger(KnowledgeService.name);

  /* eslint-disable no-dupe-args, no-redeclare --
     False positive: each `@Inject(...)` parameter decorator is read as a repeated
     parameter named `Inject`. It is how Nest injects by token. */
  constructor(
    @Inject(PERSONAL_AI_STORE) private readonly store: PersonalAiStore,
    @Inject(RAG_STORE) private readonly vectors: VectorStore,
    @Inject(RAG_EMBEDDER) private readonly embedder: Embedder,
    private readonly audit: AuditService,
  ) {}
  /* eslint-enable no-dupe-args, no-redeclare */

  /** Saves the text in chunks. The index is best effort: the text is kept even if indexing fails. */
  async save(
    accountId: string,
    input: { title: string; text: string; source?: string },
  ): Promise<{ chunks: number; indexed: boolean }> {
    const text = input.text.slice(0, MAX_TEXT_CHARS);
    const pieces = chunkText(text);
    if (pieces.length === 0) return { chunks: 0, indexed: false };
    const records = await this.store.addChunks(
      accountId,
      pieces.map((piece, position) => ({
        title: input.title.slice(0, 200),
        source: input.source ?? 'user',
        position,
        text: piece,
      })),
    );
    let indexed = true;
    try {
      await this.index(accountId, records);
    } catch {
      indexed = false;
      this.logger.warn(
        'Chunks saved but not indexed; they stay searchable by text',
      );
    }
    await this.audit.record(
      accountId,
      'knowledge_save',
      'ok',
      `"${input.title}": ${records.length} chunk(s)${indexed ? '' : ' (index unavailable)'}`,
    );
    return { chunks: records.length, indexed };
  }

  async search(
    accountId: string,
    query: string,
    topK = 5,
  ): Promise<KnowledgeSearch> {
    let result: KnowledgeSearch;
    try {
      result = await this.semantic(accountId, query, topK);
    } catch {
      result = {
        hits: await this.textual(accountId, query, topK),
        degraded: true,
      };
    }
    await this.audit.record(
      accountId,
      'knowledge_search',
      'ok',
      `"${query.slice(0, 120)}": ${result.hits.length} hit(s)${result.degraded ? ' (text search only)' : ''}`,
    );
    return result;
  }

  async forget(accountId: string, title: string): Promise<number> {
    const ids = await this.store.deleteChunksByTitle(accountId, title);
    if (ids.length > 0) {
      try {
        await this.vectors.deleteIds(
          vectorNamespace(accountId),
          ids.map(vectorId),
        );
      } catch {
        this.logger.warn('Could not remove chunks from the index');
      }
    }
    await this.audit.record(
      accountId,
      'knowledge_forget',
      'ok',
      `"${title}": ${ids.length} chunk(s) removed`,
    );
    return ids.length;
  }

  private async semantic(
    accountId: string,
    query: string,
    topK: number,
  ): Promise<KnowledgeSearch> {
    const namespace = vectorNamespace(accountId);
    const [vector] = await this.embedder.embed([query]);
    if (!vector) return { hits: [], degraded: true };
    let matches = await this.vectors.searchChunks(namespace, vector, topK);
    if (matches.length === 0) {
      // Empty can mean "nothing relevant" or "the index lost its data": rebuild when it is the latter.
      if (await this.rebuildIfEmpty(accountId)) {
        matches = await this.vectors.searchChunks(namespace, vector, topK);
      }
    }
    const byId = new Map(
      (await this.store.listChunks(accountId)).map((chunk) => [
        chunk.id,
        chunk,
      ]),
    );
    // A chunk forgotten in PostgreSQL must never come back from a stale index (CA10).
    const hits = matches
      .filter((match) => byId.has(match.docId))
      .map((match) => ({
        title: byId.get(match.docId)?.title ?? 'note',
        text: match.text,
        score: match.score,
      }));
    return { hits, degraded: false };
  }

  private async textual(
    accountId: string,
    query: string,
    topK: number,
  ): Promise<KnowledgeHit[]> {
    const chunks = await this.store.searchChunksByText(accountId, query, topK);
    return chunks.map((chunk) => ({
      title: chunk.title,
      text: chunk.text,
      score: null,
    }));
  }

  /** Rebuilds the index from PostgreSQL when it holds nothing for the account. Returns whether it did. */
  private async rebuildIfEmpty(accountId: string): Promise<boolean> {
    const namespace = vectorNamespace(accountId);
    if ((await this.vectors.listIds(namespace, 'pai:')).length > 0)
      return false;
    const chunks = await this.store.listChunks(accountId);
    if (chunks.length === 0) return false;
    for (let i = 0; i < chunks.length; i += REINDEX_BATCH) {
      await this.index(accountId, chunks.slice(i, i + REINDEX_BATCH));
    }
    return true;
  }

  private async index(accountId: string, chunks: ChunkRecord[]): Promise<void> {
    const values = await this.embedder.embed(chunks.map((chunk) => chunk.text));
    const records: VectorRecord[] = chunks.map((chunk, i) => ({
      id: vectorId(chunk.id),
      values: values[i] ?? [],
      metadata: {
        kind: 'chunk',
        docId: chunk.id,
        position: chunk.position,
        text: chunk.text,
        title: chunk.title,
      },
    }));
    await this.vectors.upsert(vectorNamespace(accountId), records);
  }
}
