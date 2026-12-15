import { Logger } from '@nestjs/common';
import { z } from 'zod';
import type { RagConfig } from './rag.config.js';
import { RagUnavailableError } from './rag.errors.js';

export type DocumentRecord = {
  id: string;
  name: string;
  source: 'text' | 'file';
  type: string;
  sizeBytes: number;
  chunks: number;
  createdAt: string;
};

export type VectorRecord = {
  id: string;
  values: number[];
  metadata: Record<string, string | number>;
};

export type ChunkMatch = {
  score: number;
  docId: string;
  position: number;
  text: string;
};

/**
 * Every operation is scoped to a namespace: one per account (spec 016), so an
 * account never reads, lists or deletes another's documents. The empty
 * namespace is the database's default one, where the pre-accounts documents live.
 */
export interface VectorStore {
  /** Throws RagUnavailableError when the database cannot be reached. */
  ping(): Promise<void>;
  totalVectors(): Promise<number>;
  upsert(namespace: string, records: VectorRecord[]): Promise<void>;
  deleteIds(namespace: string, ids: string[]): Promise<void>;
  /** Nearest chunk records (never document manifests) to the query vector. */
  searchChunks(
    namespace: string,
    vector: number[],
    topK: number,
  ): Promise<ChunkMatch[]>;
  /** Ids of the records whose id starts with the prefix. */
  listIds(namespace: string, prefix: string): Promise<string[]>;
  listDocuments(namespace: string): Promise<DocumentRecord[]>;
}

const API_VERSION = '2025-01';
// A 1536-dimension vector is ~32 KB of JSON; Pinecone caps a request at ~2 MB,
// and the local emulator drops the connection above that (found in live QA
// with 100 per batch). 25 keeps a request near 1 MB.
const UPSERT_BATCH = 25;
const DELETE_BATCH = 1000;
const FETCH_BATCH = 50;
const UNAVAILABLE = 'The vector database is not available.';

/** The default namespace is selected by omitting the parameter. */
function inNamespace(namespace: string): { namespace?: string } {
  return namespace ? { namespace } : {};
}

const documentMetadata = z.object({
  kind: z.literal('document'),
  name: z.string(),
  source: z.enum(['text', 'file']),
  type: z.string(),
  sizeBytes: z.number(),
  chunks: z.number(),
  createdAt: z.string(),
});

/** Pinecone (Local) through its REST API. The index is created on demand. */
export class PineconeVectorStore implements VectorStore {
  private host: string | null = null;
  private readonly logger = new Logger(PineconeVectorStore.name);

  constructor(
    private readonly config: RagConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private headers(): Record<string, string> {
    return {
      'Api-Key': this.config.pineconeApiKey,
      'X-Pinecone-API-Version': API_VERSION,
      'Content-Type': 'application/json',
    };
  }

  private async send(url: string, init: RequestInit = {}): Promise<Response> {
    try {
      return await this.fetchImpl(url, {
        ...init,
        headers: this.headers(),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      this.host = null;
      this.logger.warn('Could not reach the vector database');
      throw new RagUnavailableError('vector-database', UNAVAILABLE);
    }
  }

  private async resolveHost(): Promise<string> {
    if (this.host) return this.host;
    const base = `${this.config.pineconeUrl}/indexes`;
    let response = await this.send(`${base}/${this.config.indexName}`);
    if (response.status === 404) {
      response = await this.send(base, {
        method: 'POST',
        body: JSON.stringify({
          name: this.config.indexName,
          dimension: this.config.embeddingDimension,
          metric: 'cosine',
          spec: { serverless: { cloud: 'aws', region: 'us-east-1' } },
        }),
      });
      // Another request may have created it first.
      if (response.status === 409) {
        response = await this.send(`${base}/${this.config.indexName}`);
      }
    }
    if (!response.ok) {
      this.logger.warn(`Index lookup refused with status ${response.status}`);
      throw new RagUnavailableError('vector-database', UNAVAILABLE);
    }
    const body = z
      .object({ host: z.string() })
      .safeParse(await response.json());
    if (!body.success) {
      throw new RagUnavailableError('vector-database', UNAVAILABLE);
    }
    const host = body.data.host;
    this.host = /^https?:\/\//.test(host) ? host : `http://${host}`;
    return this.host;
  }

  /**
   * Data-plane call. A restarted database leaves the cached host stale (the
   * connection fails or the index is gone), so the host is forgotten and the
   * call is retried once against a freshly resolved (or recreated) index.
   * Every operation used here is idempotent, so the retry is safe.
   */
  private async data(path: string, init: RequestInit = {}): Promise<Response> {
    for (let attempt = 0; ; attempt += 1) {
      const usedCachedHost = this.host !== null;
      let response: Response;
      try {
        response = await this.send(`${await this.resolveHost()}${path}`, init);
      } catch (error) {
        // `send` already cleared the cached host on a connection failure.
        if (usedCachedHost && attempt === 0) continue;
        throw error;
      }
      if (response.status === 404) {
        this.host = null;
        if (attempt === 0) continue;
        return response;
      }
      if (!response.ok) {
        this.logger.warn(
          `Request ${init.method ?? 'GET'} ${path.split('?')[0]} refused with status ${response.status}`,
        );
        throw new RagUnavailableError('vector-database', UNAVAILABLE);
      }
      return response;
    }
  }

  async ping(): Promise<void> {
    await this.resolveHost();
  }

  async totalVectors(): Promise<number> {
    const response = await this.data('/describe_index_stats', {
      method: 'POST',
      body: '{}',
    });
    if (!response.ok) return 0;
    const body = z
      .object({ totalVectorCount: z.number() })
      .safeParse(await response.json());
    return body.success ? body.data.totalVectorCount : 0;
  }

  async upsert(namespace: string, records: VectorRecord[]): Promise<void> {
    for (let i = 0; i < records.length; i += UPSERT_BATCH) {
      const response = await this.data('/vectors/upsert', {
        method: 'POST',
        body: JSON.stringify({
          vectors: records.slice(i, i + UPSERT_BATCH),
          ...inNamespace(namespace),
        }),
      });
      if (!response.ok)
        throw new RagUnavailableError('vector-database', UNAVAILABLE);
    }
  }

  async deleteIds(namespace: string, ids: string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += DELETE_BATCH) {
      await this.data('/vectors/delete', {
        method: 'POST',
        body: JSON.stringify({
          ids: ids.slice(i, i + DELETE_BATCH),
          ...inNamespace(namespace),
        }),
      });
    }
  }

  async searchChunks(
    namespace: string,
    vector: number[],
    topK: number,
  ): Promise<ChunkMatch[]> {
    const response = await this.data('/query', {
      method: 'POST',
      body: JSON.stringify({
        vector,
        topK,
        includeMetadata: true,
        filter: { kind: { $eq: 'chunk' } },
        ...inNamespace(namespace),
      }),
    });
    if (!response.ok) return [];
    const body = z
      .object({
        matches: z
          .array(
            z.object({
              score: z.number(),
              metadata: z.object({
                docId: z.string(),
                position: z.number(),
                text: z.string(),
              }),
            }),
          )
          .default([]),
      })
      .safeParse(await response.json());
    if (!body.success) return [];
    return body.data.matches.map((m) => ({
      score: m.score,
      docId: m.metadata.docId,
      position: m.metadata.position,
      text: m.metadata.text,
    }));
  }

  async listIds(namespace: string, prefix: string): Promise<string[]> {
    const ids: string[] = [];
    let token: string | undefined;
    do {
      const query = new URLSearchParams({ prefix, limit: '100' });
      if (namespace) query.set('namespace', namespace);
      if (token) query.set('paginationToken', token);
      const response = await this.data(`/vectors/list?${query.toString()}`);
      if (!response.ok) return [];
      const body = z
        .object({
          vectors: z.array(z.object({ id: z.string() })).default([]),
          pagination: z.object({ next: z.string() }).optional(),
        })
        .parse(await response.json());
      ids.push(...body.vectors.map((v) => v.id));
      token = body.pagination?.next;
    } while (token);
    return ids;
  }

  async listDocuments(namespace: string): Promise<DocumentRecord[]> {
    const ids = await this.listIds(namespace, 'doc:');
    const documents: DocumentRecord[] = [];
    for (let i = 0; i < ids.length; i += FETCH_BATCH) {
      const query = new URLSearchParams();
      if (namespace) query.set('namespace', namespace);
      for (const id of ids.slice(i, i + FETCH_BATCH)) query.append('ids', id);
      const response = await this.data(`/vectors/fetch?${query.toString()}`);
      if (!response.ok) continue;
      const body = z
        .object({
          vectors: z.record(
            z.string(),
            z.object({ id: z.string(), metadata: z.unknown() }),
          ),
        })
        .parse(await response.json());
      for (const vector of Object.values(body.vectors)) {
        const meta = documentMetadata.safeParse(vector.metadata);
        if (!meta.success) continue;
        documents.push({
          id: vector.id.slice('doc:'.length),
          name: meta.data.name,
          source: meta.data.source,
          type: meta.data.type,
          sizeBytes: meta.data.sizeBytes,
          chunks: meta.data.chunks,
          createdAt: meta.data.createdAt,
        });
      }
    }
    return documents.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}
