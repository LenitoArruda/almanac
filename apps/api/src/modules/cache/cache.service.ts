import { Logger } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { maskSecrets } from '../agents/secrets.js';
import type { CacheConfig } from './cache.config.js';
import {
  CACHE_SCOPES,
  type CacheLayer,
  type CacheScope,
  type CacheSource,
} from './cache.types.js';

type LayerCounters = { hits: number; misses: number };
type ScopeStats = {
  redis: LayerCounters;
  postgres: LayerCounters;
  writes: number;
};

export type CacheStats = {
  enabled: boolean;
  layers: {
    redis: { available: boolean; entries: number | null };
    postgres: { available: boolean; entries: number | null };
  };
  scopes: Record<CacheScope, ScopeStats>;
};

export type CacheResult<T> = { value: T; source: CacheSource };

export type CacheOptions<T> = {
  /** Return false to skip storing a result (e.g. an empty model reply). */
  cacheable?: (value: T) => boolean;
};

function maskDeep(value: unknown): unknown {
  if (typeof value === 'string') return maskSecrets(value);
  if (Array.isArray(value)) return value.map(maskDeep);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, maskDeep(item)]),
    );
  }
  return value;
}

/** Accounts are ids (or `legacy`): no separators or glob characters can reach a cache key. */
function assertAccount(account: string): string {
  if (!/^[A-Za-z0-9-]+$/.test(account)) {
    throw new Error('Invalid cache account');
  }
  return account;
}

const emptyStats = (): ScopeStats => ({
  redis: { hits: 0, misses: 0 },
  postgres: { hits: 0, misses: 0 },
  writes: 0,
});

/**
 * Two-layer cache (spec 014). Reads go memory (Redis) → storage (PostgreSQL) →
 * origin; a storage hit refills memory and an origin result is written to both.
 * A failing layer is logged and treated as a miss: the cache never fails a run.
 */
export class CacheService {
  private readonly logger = new Logger(CacheService.name);
  // Counters are per account too: one account never sees another's activity.
  private readonly stats = new Map<string, Record<CacheScope, ScopeStats>>();

  constructor(
    private readonly config: CacheConfig,
    private readonly memory: CacheLayer | null,
    private readonly storage: CacheLayer | null,
  ) {}

  get enabled(): boolean {
    return this.config.enabled;
  }

  /** The input is reduced to a hash, so it is never stored in clear. */
  static keyFor(parts: unknown): string {
    return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
  }

  async getOrCompute<T>(
    scope: CacheScope,
    account: string,
    keyParts: unknown,
    compute: () => Promise<T>,
    options: CacheOptions<T> = {},
  ): Promise<CacheResult<T>> {
    if (!this.config.enabled) {
      return { value: await compute(), source: 'origin' };
    }
    // Every entry is stored under its account, so accounts never share an entry.
    const key = `${assertAccount(account)}:${CacheService.keyFor(keyParts)}`;

    const fromMemory = await this.read<T>(this.memory, account, scope, key);
    if (fromMemory.hit) return { value: fromMemory.value, source: 'redis' };

    const fromStorage = await this.read<T>(this.storage, account, scope, key);
    if (fromStorage.hit) {
      // Refill the fast layer; best-effort.
      void this.write(
        this.memory,
        scope,
        key,
        JSON.stringify(fromStorage.value),
        this.config.memoryTtlSeconds,
      );
      return { value: fromStorage.value, source: 'postgres' };
    }

    // Errors from the origin propagate and nothing is stored.
    const value = await compute();
    if (!options.cacheable || options.cacheable(value)) {
      await this.store(account, scope, key, value);
    }
    return { value, source: 'origin' };
  }

  /** Removes only the entries of `account` (all scopes, or one). */
  async clear(
    account: string,
    scope?: CacheScope,
  ): Promise<{ redis: number; postgres: number }> {
    assertAccount(account);
    const removed = { redis: 0, postgres: 0 };
    for (const layer of [this.memory, this.storage]) {
      if (!layer) continue;
      try {
        removed[layer.name] = await layer.clear(account, scope);
      } catch (error) {
        this.warn(layer, 'clear', error);
      }
    }
    return removed;
  }

  async snapshot(account: string): Promise<CacheStats> {
    assertAccount(account);
    const layer = async (l: CacheLayer | null) => ({
      available: l?.isAvailable() ?? false,
      entries: (await l?.size(account).catch(() => null)) ?? null,
    });
    return {
      enabled: this.config.enabled,
      layers: {
        redis: await layer(this.memory),
        postgres: await layer(this.storage),
      },
      scopes: structuredClone(this.statsFor(account)),
    };
  }

  private statsFor(account: string): Record<CacheScope, ScopeStats> {
    let stats = this.stats.get(account);
    if (!stats) {
      stats = { llm: emptyStats(), 'rag.search': emptyStats() };
      this.stats.set(account, stats);
    }
    return stats;
  }

  private async read<T>(
    layer: CacheLayer | null,
    account: string,
    scope: CacheScope,
    key: string,
  ): Promise<{ hit: true; value: T } | { hit: false }> {
    if (!layer || !layer.isAvailable()) return { hit: false };
    const counters = this.statsFor(account)[scope][layer.name];
    try {
      const raw = await layer.get(scope, key);
      if (raw !== null) {
        const value = JSON.parse(raw) as T;
        counters.hits += 1;
        return { hit: true, value };
      }
    } catch (error) {
      // Layer error or corrupt entry: behaves as a miss.
      this.warn(layer, 'read', error);
    }
    counters.misses += 1;
    return { hit: false };
  }

  private async store(
    account: string,
    scope: CacheScope,
    key: string,
    value: unknown,
  ): Promise<void> {
    const text = JSON.stringify(maskDeep(value));
    if (
      text === undefined ||
      Buffer.byteLength(text, 'utf8') > this.config.maxEntryBytes
    ) {
      return;
    }
    const results = await Promise.all([
      this.write(this.memory, scope, key, text, this.config.memoryTtlSeconds),
      this.write(this.storage, scope, key, text, this.config.storageTtlSeconds),
    ]);
    if (results.some(Boolean)) this.statsFor(account)[scope].writes += 1;
  }

  private async write(
    layer: CacheLayer | null,
    scope: CacheScope,
    key: string,
    text: string,
    ttlSeconds: number,
  ): Promise<boolean> {
    if (!layer || !layer.isAvailable()) return false;
    try {
      await layer.set(scope, key, text, ttlSeconds);
      return true;
    } catch (error) {
      this.warn(layer, 'write', error);
      return false;
    }
  }

  private warn(layer: CacheLayer, action: string, error: unknown): void {
    const message = error instanceof Error ? error.message : 'unknown error';
    this.logger.warn(`Cache ${layer.name} ${action} failed: ${message}`);
  }
}

export { CACHE_SCOPES };
