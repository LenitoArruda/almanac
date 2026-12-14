import type {
  AgentMemoryStore,
  MemoryFact,
  SaveFactResult,
} from './agent-memory.repository.js';

/** In-memory stand-in for the facts table, used only by unit tests. */
export class FakeMemoryStore implements AgentMemoryStore {
  readonly facts = new Map<
    string,
    Map<string, { value: string; at: number }>
  >();
  private clock = 0;
  failReads = false;

  private bucket(agentId: string) {
    let bucket = this.facts.get(agentId);
    if (!bucket) {
      bucket = new Map();
      this.facts.set(agentId, bucket);
    }
    return bucket;
  }

  list(agentId: string): Promise<MemoryFact[]> {
    if (this.failReads) return Promise.reject(new Error('db down'));
    const rows = [...this.bucket(agentId)].map(([key, row]) => ({
      key,
      value: row.value,
      at: row.at,
    }));
    rows.sort((a, b) => b.at - a.at || a.key.localeCompare(b.key));
    return Promise.resolve(
      rows.map((row) => ({
        key: row.key,
        value: row.value,
        updatedAt: new Date(row.at).toISOString(),
      })),
    );
  }

  async get(agentId: string, key: string): Promise<MemoryFact | null> {
    const facts = await this.list(agentId);
    return facts.find((fact) => fact.key === key) ?? null;
  }

  save(
    agentId: string,
    key: string,
    value: string,
    maxKeys: number,
  ): Promise<SaveFactResult> {
    const bucket = this.bucket(agentId);
    const replaced = bucket.has(key);
    if (!replaced && bucket.size >= maxKeys) {
      return Promise.resolve({ saved: false, reason: 'limit' });
    }
    this.clock += 1;
    bucket.set(key, { value, at: this.clock * 1000 });
    return Promise.resolve({ saved: true, replaced });
  }

  remove(agentId: string, key: string): Promise<boolean> {
    return Promise.resolve(this.bucket(agentId).delete(key));
  }
}
