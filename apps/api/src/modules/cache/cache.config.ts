export type CacheConfig = {
  enabled: boolean;
  redisUrl: string;
  /** TTL of the in-memory layer (Redis), in seconds. */
  memoryTtlSeconds: number;
  /** TTL of the durable layer (PostgreSQL), in seconds. */
  storageTtlSeconds: number;
  maxEntryBytes: number;
};

export const CACHE_CONFIG = Symbol('CACHE_CONFIG');

// Defaults proposed in spec 014, open decision 3.
const DEFAULTS = {
  memoryTtlSeconds: 60 * 60,
  storageTtlSeconds: 24 * 60 * 60,
  maxEntryBytes: 256 * 1024,
} as const;

function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

export function readCacheConfig(
  env: NodeJS.ProcessEnv = process.env,
): CacheConfig {
  const flag = env.CACHE_ENABLED?.trim().toLowerCase();
  return {
    enabled: flag !== 'false' && flag !== '0',
    redisUrl: env.REDIS_URL?.trim() || 'redis://localhost:6379',
    memoryTtlSeconds: positiveInt(
      env.CACHE_MEMORY_TTL_SECONDS,
      DEFAULTS.memoryTtlSeconds,
    ),
    storageTtlSeconds: positiveInt(
      env.CACHE_STORAGE_TTL_SECONDS,
      DEFAULTS.storageTtlSeconds,
    ),
    maxEntryBytes: positiveInt(
      env.CACHE_MAX_ENTRY_BYTES,
      DEFAULTS.maxEntryBytes,
    ),
  };
}
