import type { Embedder } from './embeddings.js';
import { RagUnavailableError } from './rag.errors.js';
import type {
  ChunkMatch,
  DocumentRecord,
  VectorRecord,
  VectorStore,
} from './vector-store.js';

export class FakeVectorStore implements VectorStore {
  records = new Map<string, VectorRecord>();
  down = false;
  /** Fails the next N upserts after they start (simulates the database dropping mid-ingestion). */
  failUpsertAfter: number | null = null;
  private upserts = 0;

  ping(): Promise<void> {
    if (this.down) {
      return Promise.reject(
        new RagUnavailableError(
          'vector-database',
          'The vector database is not available.',
        ),
      );
    }
    return Promise.resolve();
  }
  totalVectors(): Promise<number> {
    return Promise.resolve(this.records.size);
  }
  upsert(records: VectorRecord[]): Promise<void> {
    this.upserts += 1;
    if (this.failUpsertAfter !== null && this.upserts > this.failUpsertAfter) {
      return Promise.reject(
        new RagUnavailableError(
          'vector-database',
          'The vector database is not available.',
        ),
      );
    }
    for (const r of records) this.records.set(r.id, r);
    return Promise.resolve();
  }
  deleteIds(ids: string[]): Promise<void> {
    for (const id of ids) this.records.delete(id);
    return Promise.resolve();
  }
  searchChunks(vector: number[], topK: number): Promise<ChunkMatch[]> {
    const cos = (a: number[], b: number[]) => {
      const dot = a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);
      const na = Math.hypot(...a);
      const nb = Math.hypot(...b);
      return na && nb ? dot / (na * nb) : 0;
    };
    return Promise.resolve(
      [...this.records.values()]
        .filter((r) => r.metadata.kind === 'chunk')
        .map((r) => ({
          score: cos(vector, r.values),
          docId: String(r.metadata.docId),
          position: Number(r.metadata.position),
          text: String(r.metadata.text),
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, topK),
    );
  }
  listIds(prefix: string): Promise<string[]> {
    return Promise.resolve(
      [...this.records.keys()].filter((id) => id.startsWith(prefix)),
    );
  }
  listDocuments(): Promise<DocumentRecord[]> {
    const docs = [...this.records.values()]
      .filter((r) => r.metadata.kind === 'document')
      .map((r) => ({
        id: r.id.slice('doc:'.length),
        name: String(r.metadata.name),
        source: r.metadata.source as 'text' | 'file',
        type: String(r.metadata.type),
        sizeBytes: Number(r.metadata.sizeBytes),
        chunks: Number(r.metadata.chunks),
        createdAt: String(r.metadata.createdAt),
      }));
    return Promise.resolve(
      docs.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  }
  /** Simulates a restarted in-memory database. */
  wipe() {
    this.records.clear();
  }
}

export class FakeEmbedder implements Embedder {
  configured = true;
  fail = false;
  assertConfigured(): void {
    if (!this.configured) {
      throw new RagUnavailableError(
        'embeddings',
        'The embeddings provider is not configured.',
      );
    }
  }
  embed(texts: string[]): Promise<number[][]> {
    if (this.fail) {
      return Promise.reject(
        new RagUnavailableError(
          'embeddings',
          'The embeddings provider refused the request (429).',
        ),
      );
    }
    return Promise.resolve(texts.map((t) => [t.length, 1, 0]));
  }
}
