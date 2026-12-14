/** What can be cached (spec 014): model generations and RAG searches. */
export const CACHE_SCOPES = ['llm', 'rag.search'] as const;
export type CacheScope = (typeof CACHE_SCOPES)[number];

/** Which layer answered a read; `origin` means nothing was cached. */
export type CacheSource = 'redis' | 'postgres' | 'origin';
export type CacheLayerName = Exclude<CacheSource, 'origin'>;

/** One storage layer. Implementations may throw: the service turns that into a miss. */
export interface CacheLayer {
  readonly name: CacheLayerName;
  get(scope: CacheScope, key: string): Promise<string | null>;
  set(
    scope: CacheScope,
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<void>;
  /** Removes entries (all, or one scope) and returns how many. */
  clear(scope?: CacheScope): Promise<number>;
  /** Active entries, when the layer can tell cheaply. */
  size(): Promise<number | null>;
  isAvailable(): boolean;
}
