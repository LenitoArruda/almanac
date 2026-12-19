import { Logger } from '@nestjs/common';
import { createClient } from 'redis';
import type { CacheLayer, CacheScope } from './cache.types.js';

const PREFIX = 'almanac:cache';

/** In-memory layer. Optional: a missing Redis never blocks boot or runs. */
export class RedisCacheLayer implements CacheLayer {
  readonly name = 'redis' as const;
  private readonly logger = new Logger(RedisCacheLayer.name);
  private readonly client;

  constructor(url: string) {
    this.client = createClient({
      url,
      // Fail fast while disconnected instead of queueing commands behind a dead server.
      disableOfflineQueue: true,
      socket: {
        connectTimeout: 2000,
        reconnectStrategy: (retries: number) => Math.min(retries * 500, 10_000),
      },
    });
    this.client.on('error', () => {
      // Reported once per failure by connect(); avoids unhandled 'error' events.
    });
  }

  /** Connects in the background; failures only degrade the cache. */
  connect(): void {
    this.client.connect().catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(
        `Redis unavailable, cache will use PostgreSQL only: ${message}`,
      );
    });
  }

  async close(): Promise<void> {
    if (this.client.isOpen) await this.client.close();
  }

  isAvailable(): boolean {
    return this.client.isReady;
  }

  async get(scope: CacheScope, key: string): Promise<string | null> {
    return this.client.get(`${PREFIX}:${scope}:${key}`);
  }

  async set(
    scope: CacheScope,
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<void> {
    await this.client.set(`${PREFIX}:${scope}:${key}`, value, {
      EX: ttlSeconds,
    });
  }

  async clear(account: string, scope?: CacheScope): Promise<number> {
    let removed = 0;
    for await (const keys of this.client.scanIterator({
      // Keys are `<prefix>:<scope>:<account>:<hash>`; accounts are validated (no glob characters).
      MATCH: `${PREFIX}:${scope ?? '*'}:${account}:*`,
      COUNT: 200,
    })) {
      if (keys.length > 0) removed += await this.client.del(keys);
    }
    return removed;
  }

  size(_account: string): Promise<number | null> {
    return Promise.resolve(null);
  }
}
