import type { Embedder } from './embeddings.js';
import { RagUnavailableError } from './rag.errors.js';
import type {
  ChunkMatch,
  DocumentRecord,
  VectorRecord,
  VectorStore,
} from './vector-store.js';

export class FakeVectorStore implements VectorStore {
  /** Records by namespace, like the real database. */
  namespaces = new Map<string, Map<string, VectorRecord>>();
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
  /** The records of the default namespace (what the tests of one account look at). */
  get records(): Map<string, VectorRecord> {
    return this.in('');
  }
  in(namespace: string): Map<string, VectorRecord> {
    let records = this.namespaces.get(namespace);
    if (!records) {
      records = new Map();
      this.namespaces.set(namespace, records);
    }
    return records;
  }
  totalVectors(): Promise<number> {
    let total = 0;
    for (const records of this.namespaces.values()) total += records.size;
    return Promise.resolve(total);
  }
  upsert(namespace: string, records: VectorRecord[]): Promise<void> {
    this.upserts += 1;
    if (this.failUpsertAfter !== null && this.upserts > this.failUpsertAfter) {
      return Promise.reject(
        new RagUnavailableError(
          'vector-database',
          'The vector database is not available.',
        ),
      );
    }
    const target = this.in(namespace);
    for (const r of records) target.set(r.id, r);
    return Promise.resolve();
  }
  deleteIds(namespace: string, ids: string[]): Promise<void> {
    const target = this.in(namespace);
    for (const id of ids) target.delete(id);
    return Promise.resolve();
  }
  searchChunks(
    namespace: string,
    vector: number[],
    topK: number,
  ): Promise<ChunkMatch[]> {
    const cos = (a: number[], b: number[]) => {
      const dot = a.reduce((s, x, i) => s + x * (b[i] ?? 0), 0);
      const na = Math.hypot(...a);
      const nb = Math.hypot(...b);
      return na && nb ? dot / (na * nb) : 0;
    };
    return Promise.resolve(
      [...this.in(namespace).values()]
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
  listIds(namespace: string, prefix: string): Promise<string[]> {
    return Promise.resolve(
      [...this.in(namespace).keys()].filter((id) => id.startsWith(prefix)),
    );
  }
  listDocuments(namespace: string): Promise<DocumentRecord[]> {
    const docs = [...this.in(namespace).values()]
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
    this.namespaces.clear();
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
