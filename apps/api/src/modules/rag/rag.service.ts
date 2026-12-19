import { Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { chunkText } from './chunker.js';
import type { Embedder } from './embeddings.js';
import {
  extensionOf,
  extractFileText,
  isSupportedExtension,
} from './extract.js';
import type { CacheService } from '../cache/cache.service.js';
import type { CacheLayerName } from '../cache/cache.types.js';
import { type RagConfig } from './rag.config.js';
import {
  RagCapacityError,
  RagRejectedError,
  RagUnavailableError,
} from './rag.errors.js';
import type { DocumentRecord, VectorStore } from './vector-store.js';

export const RAG_STORE = Symbol('RAG_STORE');
export const RAG_EMBEDDER = Symbol('RAG_EMBEDDER');

/**
 * Whose documents an operation touches (spec 016): the vector namespace of the
 * account and the account itself, which partitions the search cache.
 */
export type RagScope = { account: string; namespace: string };

export type UploadedFileInput = { originalname: string; buffer: Buffer };

export type SearchHit = {
  score: number;
  sourceId: string;
  title: string;
  text: string;
};

export type SourceSummary = {
  id: string;
  title: string;
  kind: 'text' | 'file';
  chunkCount: number;
};

export type FileResult =
  | { name: string; status: 'ingested'; document: DocumentRecord }
  | { name: string; status: 'rejected' | 'failed'; reason: string };

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function defaultTextTitle(now = new Date()): string {
  return `Text ${now.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

export class RagService {
  private readonly logger = new Logger(RagService.name);

  constructor(
    private readonly config: RagConfig,
    private readonly store: VectorStore,
    private readonly embedder: Embedder,
    private readonly cache?: CacheService,
  ) {}

  /** Both dependencies must be usable, otherwise the whole request fails with 503. */
  private async assertReady(): Promise<void> {
    this.embedder.assertConfigured();
    await this.store.ping();
  }

  async ingestText(scope: RagScope, title: string | undefined, text: string) {
    await this.assertReady();
    const name = title?.trim() || defaultTextTitle();
    return this.ingest(scope, {
      name,
      source: 'text',
      type: 'text',
      sizeBytes: Buffer.byteLength(text, 'utf8'),
      text,
    });
  }

  async ingestFiles(
    scope: RagScope,
    files: UploadedFileInput[],
  ): Promise<FileResult[]> {
    await this.assertReady();
    const results: FileResult[] = [];
    for (const file of files) {
      // multer decodes names as latin1; restore UTF-8.
      const name = Buffer.from(file.originalname, 'latin1').toString('utf8');
      results.push(await this.ingestFile(scope, name, file.buffer));
    }
    return results;
  }

  private async ingestFile(
    scope: RagScope,
    name: string,
    buffer: Buffer,
  ): Promise<FileResult> {
    try {
      const ext = extensionOf(name);
      if (!isSupportedExtension(ext)) {
        throw new RagRejectedError(
          'Unsupported file type. Use .md, .txt, .pdf, .doc or .docx.',
        );
      }
      if (buffer.length === 0) throw new RagRejectedError('The file is empty.');
      if (buffer.length > this.config.maxFileBytes) {
        throw new RagRejectedError('The file is larger than 10 MB.');
      }
      const text = await extractFileText(ext, buffer);
      const document = await this.ingest(scope, {
        name,
        source: 'file',
        type: ext.slice(1),
        sizeBytes: buffer.length,
        text,
      });
      return { name, status: 'ingested', document };
    } catch (error) {
      if (error instanceof RagRejectedError) {
        return { name, status: 'rejected', reason: error.message };
      }
      if (
        error instanceof RagUnavailableError ||
        error instanceof RagCapacityError
      ) {
        return { name, status: 'failed', reason: error.message };
      }
      this.logger.error(`Ingestion failed for a file: ${describe(error)}`);
      return {
        name,
        status: 'failed',
        reason: 'The file could not be ingested.',
      };
    }
  }

  /**
   * Chunks, embeds and stores one document. Chunks are written first and the
   * manifest last: only the manifest makes a document visible, and a failure
   * removes whatever was already written (spec 013, CA9).
   */
  private async ingest(
    scope: RagScope,
    input: {
      name: string;
      source: 'text' | 'file';
      type: string;
      sizeBytes: number;
      text: string;
    },
  ): Promise<DocumentRecord> {
    const chunks = chunkText(
      input.text,
      this.config.chunkSize,
      this.config.chunkOverlap,
    );
    if (chunks.length === 0) {
      throw new RagRejectedError('The content has no text.');
    }

    const stored = await this.store.totalVectors();
    if (stored + chunks.length + 1 > this.config.maxIndexVectors) {
      throw new RagCapacityError(
        'The local vector database has no room for this document.',
      );
    }

    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const chunkIds = chunks.map((_, n) => `chunk:${id}#${n}`);
    try {
      const vectors = await this.embedder.embed(chunks);
      await this.store.upsert(
        scope.namespace,
        chunks.map((text, n) => ({
          id: chunkIds[n] as string,
          values: vectors[n] as number[],
          metadata: { kind: 'chunk', docId: id, position: n, text },
        })),
      );
      const document: DocumentRecord = {
        id,
        name: input.name,
        source: input.source,
        type: input.type,
        sizeBytes: input.sizeBytes,
        chunks: chunks.length,
        createdAt,
      };
      await this.store.upsert(scope.namespace, [
        {
          id: `doc:${id}`,
          // The manifest needs a vector; reuse the first chunk's. Searches must filter kind = chunk.
          values: vectors[0] as number[],
          metadata: {
            kind: 'document',
            name: document.name,
            source: document.source,
            type: document.type,
            sizeBytes: document.sizeBytes,
            chunks: document.chunks,
            createdAt,
          },
        },
      ]);
      await this.invalidateCache(scope);
      return document;
    } catch (error) {
      await this.store
        .deleteIds(scope.namespace, [...chunkIds, `doc:${id}`])
        .catch(() => {
          this.logger.error(`Cleanup failed for document ${id}`);
        });
      this.logger.error(
        `Ingestion of document ${id} failed: ${describe(error)}`,
      );
      throw error;
    }
  }

  async list(scope: RagScope): Promise<DocumentRecord[]> {
    return this.store.listDocuments(scope.namespace);
  }

  /** Search results cached before a change to the corpus are no longer valid (spec 014, CA5). */
  private async invalidateCache(scope: RagScope): Promise<void> {
    if (!this.cache) return;
    try {
      // Only this account's searches: another account's corpus did not change.
      await this.cache.clear(scope.account, 'rag.search');
    } catch {
      this.logger.warn('Could not invalidate the search cache');
    }
  }

  /** Semantic search over the ingested chunks (rag.search tool). */
  async search(scope: RagScope, query: string, topK = 5): Promise<SearchHit[]> {
    return (await this.searchWithSource(scope, query, topK)).hits;
  }

  /** Same as `search`, also telling which cache layer answered (spec 014). */
  async searchWithSource(
    scope: RagScope,
    query: string,
    topK = 5,
  ): Promise<{ hits: SearchHit[]; cache?: CacheLayerName }> {
    const limit = Math.min(Math.max(Math.trunc(topK), 1), 10);
    if (!this.cache) {
      return { hits: await this.searchOrigin(scope, query, limit) };
    }
    const { value, source } = await this.cache.getOrCompute(
      'rag.search',
      scope.account,
      { query: query.trim().replace(/\s+/g, ' '), topK: limit },
      () => this.searchOrigin(scope, query, limit),
    );
    return source === 'origin'
      ? { hits: value }
      : { hits: value, cache: source };
  }

  private async searchOrigin(
    scope: RagScope,
    query: string,
    topK: number,
  ): Promise<SearchHit[]> {
    await this.assertReady();
    const [vector] = await this.embedder.embed([query]);
    if (!vector) return [];
    const matches = await this.store.searchChunks(
      scope.namespace,
      vector,
      Math.min(Math.max(Math.trunc(topK), 1), 10),
    );
    if (matches.length === 0) return [];
    const titles = new Map(
      (await this.store.listDocuments(scope.namespace)).map((d) => [
        d.id,
        d.name,
      ]),
    );
    return matches
      .filter((m) => titles.has(m.docId))
      .map((m) => ({
        score: m.score,
        sourceId: m.docId,
        title: titles.get(m.docId) as string,
        text: m.text,
      }));
  }

  /** Metadata of every ingested source, without content (rag.list_sources tool). */
  async listSources(scope: RagScope): Promise<SourceSummary[]> {
    return (await this.store.listDocuments(scope.namespace)).map((d) => ({
      id: d.id,
      title: d.name,
      kind: d.source,
      chunkCount: d.chunks,
    }));
  }

  /**
   * Idempotent: removing a missing (or malformed) id succeeds. A document of
   * another account is, from this account's namespace, simply missing: nothing
   * is removed and nothing is revealed (spec 016, CA9).
   */
  async remove(scope: RagScope, id: string): Promise<void> {
    if (!UUID.test(id)) return;
    const chunkIds = await this.store.listIds(scope.namespace, `chunk:${id}#`);
    await this.store.deleteIds(scope.namespace, [...chunkIds, `doc:${id}`]);
    await this.invalidateCache(scope);
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown error';
}
