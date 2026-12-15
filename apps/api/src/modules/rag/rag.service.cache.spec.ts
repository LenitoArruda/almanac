import { beforeEach, describe, expect, it, vi } from 'vitest';
import { makeCache } from '../cache/cache.fakes.js';
import { readRagConfig } from './rag.config.js';
import { FakeEmbedder, FakeVectorStore } from './rag.fakes.js';
import { RagService } from './rag.service.js';

describe('RagService search cache (spec 014)', () => {
  let embedder: FakeEmbedder;
  let embed: ReturnType<typeof vi.spyOn>;
  let store: FakeVectorStore;
  let service: RagService;
  let cacheParts: ReturnType<typeof makeCache>;

  beforeEach(async () => {
    store = new FakeVectorStore();
    embedder = new FakeEmbedder();
    embed = vi.spyOn(embedder, 'embed');
    cacheParts = makeCache();
    service = new RagService(
      readRagConfig({}),
      store,
      embedder,
      cacheParts.cache,
    );
    await service.ingestText('Notes', 'The cat sat on the mat.');
    embed.mockClear();
  });

  it('answers an identical search from the cache, without embedding or querying (CA4)', async () => {
    const search = vi.spyOn(store, 'searchChunks');
    const first = await service.searchWithSource('where is the cat?', 3);
    const second = await service.searchWithSource('  where   is the cat? ', 3);
    expect(first.cache).toBeUndefined();
    expect(second.cache).toBe('redis');
    expect(second.hits).toEqual(first.hits);
    expect(embed).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('treats a different topK as a different search', async () => {
    await service.search('cat', 2);
    await service.search('cat', 3);
    expect(embed).toHaveBeenCalledTimes(2);
  });

  it('invalidates cached searches when a document is ingested or removed (CA5)', async () => {
    await service.search('cat');
    await service.search('cat');
    expect(embed).toHaveBeenCalledTimes(1);

    const doc = await service.ingestText('More', 'A dog barked.');
    embed.mockClear();
    await service.search('cat');
    expect(embed).toHaveBeenCalledTimes(1); // went to the origin again

    await service.search('cat');
    await service.remove(doc.id);
    embed.mockClear();
    await service.search('cat');
    expect(embed).toHaveBeenCalledTimes(1);
  });

  it('does not cache a failed search (CA11)', async () => {
    store.down = true;
    await expect(service.search('cat')).rejects.toThrow();
    store.down = false;
    const result = await service.searchWithSource('cat');
    expect(result.cache).toBeUndefined();
    expect(result.hits.length).toBeGreaterThan(0);
  });

  it('keeps working without a cache', async () => {
    const plain = new RagService(readRagConfig({}), store, embedder);
    await expect(plain.searchWithSource('cat')).resolves.toMatchObject({
      hits: expect.any(Array),
    });
  });
});
