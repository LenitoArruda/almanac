import type { CacheConfig } from './cache.config.js';
import { CacheService } from './cache.service.js';
import type { CacheLayer, CacheLayerName, CacheScope } from './cache.types.js';

/** In-memory layer for tests; TTL is checked against `now`. */
export class FakeCacheLayer implements CacheLayer {
  entries = new Map<string, { value: string; expiresAt: number }>();
  down = false;
  /** Makes get/set/clear throw, as a broken connection would. */
  failing = false;
  gets = 0;
  sets = 0;
  now = 0;

  constructor(readonly name: CacheLayerName) {}

  isAvailable(): boolean {
    return !this.down;
  }
  private id(scope: CacheScope, key: string) {
    return `${scope}:${key}`;
  }
  private check() {
    if (this.failing) throw new Error('layer failure');
  }
  get(scope: CacheScope, key: string): Promise<string | null> {
    this.gets += 1;
    try {
      this.check();
    } catch (error) {
      return Promise.reject(error as Error);
    }
    const entry = this.entries.get(this.id(scope, key));
    return Promise.resolve(
      entry && entry.expiresAt > this.now ? entry.value : null,
    );
  }
  set(
    scope: CacheScope,
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<void> {
    this.sets += 1;
    try {
      this.check();
    } catch (error) {
      return Promise.reject(error as Error);
    }
    this.entries.set(this.id(scope, key), {
      value,
      expiresAt: this.now + ttlSeconds * 1000,
    });
    return Promise.resolve();
  }
  clear(account: string, scope?: CacheScope): Promise<number> {
    try {
      this.check();
    } catch (error) {
      return Promise.reject(error as Error);
    }
    let removed = 0;
    for (const id of [...this.entries.keys()]) {
      const [idScope, idAccount] = id.split(':');
      if (idAccount === account && (!scope || idScope === scope)) {
        this.entries.delete(id);
        removed += 1;
      }
    }
    return Promise.resolve(removed);
  }
  size(account: string): Promise<number | null> {
    return Promise.resolve(
      [...this.entries.keys()].filter((id) => id.split(':')[1] === account)
        .length,
    );
  }
}

export const TEST_CACHE_CONFIG: CacheConfig = {
  enabled: true,
  redisUrl: 'redis://test',
  memoryTtlSeconds: 60,
  storageTtlSeconds: 600,
  maxEntryBytes: 1024,
};

export function makeCache(overrides: Partial<CacheConfig> = {}) {
  const memory = new FakeCacheLayer('redis');
  const storage = new FakeCacheLayer('postgres');
  const cache = new CacheService(
    { ...TEST_CACHE_CONFIG, ...overrides },
    memory,
    storage,
  );
  return { cache, memory, storage };
}
