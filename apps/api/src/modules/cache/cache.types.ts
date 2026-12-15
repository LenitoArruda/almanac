/** What can be cached (spec 014): model generations and RAG searches. */
export const CACHE_SCOPES = ['llm', 'rag.search'] as const;
export type CacheScope = (typeof CACHE_SCOPES)[number];

/** Which layer answered a read; `origin` means nothing was cached. */
export type CacheSource = 'redis' | 'postgres' | 'origin';
export type CacheLayerName = Exclude<CacheSource, 'origin'>;

/**
 * One storage layer. Implementations may throw: the service turns that into a miss.
 * Keys passed to a layer are `<account>:<hash>`: every entry belongs to one account (spec 016).
 */
export interface CacheLayer {
  readonly name: CacheLayerName;
  get(scope: CacheScope, key: string): Promise<string | null>;
  set(
    scope: CacheScope,
    key: string,
    value: string,
    ttlSeconds: number,
  ): Promise<void>;
  /** Removes the entries of one account (all scopes, or one) and returns how many. */
  clear(account: string, scope?: CacheScope): Promise<number>;
  /** Active entries of one account, when the layer can tell cheaply. */
  size(account: string): Promise<number | null>;
  isAvailable(): boolean;
}
