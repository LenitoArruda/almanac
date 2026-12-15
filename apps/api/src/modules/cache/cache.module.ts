import {
  Global,
  Inject,
  Module,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.constants.js';
import { CacheController } from './cache.controller.js';
import {
  CACHE_CONFIG,
  readCacheConfig,
  type CacheConfig,
} from './cache.config.js';
import { CacheService } from './cache.service.js';
import { PostgresCacheLayer } from './postgres-cache-layer.js';
import { RedisCacheLayer } from './redis-cache-layer.js';

const CACHE_LAYERS = Symbol('CACHE_LAYERS');
type Layers = {
  config: CacheConfig;
  memory: RedisCacheLayer;
  storage: PostgresCacheLayer;
};

const CLEANUP_INTERVAL_MS = 10 * 60 * 1000;

@Global()
@Module({
  controllers: [CacheController],
  exports: [CacheService],
  providers: [
    { provide: CACHE_CONFIG, useFactory: () => readCacheConfig() },
    {
      provide: CACHE_LAYERS,
      useFactory: (config: CacheConfig, pool: Pool): Layers => ({
        config,
        memory: new RedisCacheLayer(config.redisUrl),
        storage: new PostgresCacheLayer(pool),
      }),
      inject: [CACHE_CONFIG, PG_POOL],
    },
    {
      provide: CacheService,
      useFactory: (config: CacheConfig, layers: Layers) =>
        new CacheService(config, layers.memory, layers.storage),
      inject: [CACHE_CONFIG, CACHE_LAYERS],
    },
  ],
})
export class CacheModule implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | undefined;

  constructor(@Inject(CACHE_LAYERS) private readonly layers: Layers) {}

  onModuleInit(): void {
    if (!this.layers.config.enabled) return;
    this.layers.memory.connect();
    this.timer = setInterval(() => {
      this.layers.storage.deleteExpired().catch(() => undefined);
    }, CLEANUP_INTERVAL_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.layers.memory.close().catch(() => undefined);
  }
}
