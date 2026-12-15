import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readRagConfig } from './rag.config.js';
import { RagUnavailableError } from './rag.errors.js';
import { PineconeVectorStore } from './vector-store.js';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('PineconeVectorStore (spec 013)', () => {
  const config = readRagConfig({});
  let fetchMock: ReturnType<typeof vi.fn>;
  let store: PineconeVectorStore;

  const calls = () =>
    fetchMock.mock.calls.map(([url, init]) => [
      (init as RequestInit | undefined)?.method ?? 'GET',
      String(url),
    ]);

  beforeEach(() => {
    fetchMock = vi.fn();
    store = new PineconeVectorStore(
      config,
      fetchMock as unknown as typeof fetch,
    );
  });

  it('creates the index on first use when it does not exist (CA2)', async () => {
    fetchMock
      .mockResolvedValueOnce(json({}, 404)) // describe
      .mockResolvedValueOnce(json({ host: 'localhost:5081' }, 201)); // create
    await store.ping();
    expect(calls()).toEqual([
      ['GET', 'http://localhost:5080/indexes/almanac-rag'],
      ['POST', 'http://localhost:5080/indexes'],
    ]);
    const body = JSON.parse(
      (fetchMock.mock.calls[1]?.[1] as RequestInit).body as string,
    );
    expect(body).toMatchObject({
      name: 'almanac-rag',
      dimension: 1536,
      metric: 'cosine',
    });
  });

  it('reuses an existing index and caches its host', async () => {
    fetchMock.mockResolvedValueOnce(json({ host: 'localhost:5081' }));
    await store.ping();
    await store.ping();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('tolerates another request creating the index first (409)', async () => {
    fetchMock
      .mockResolvedValueOnce(json({}, 404))
      .mockResolvedValueOnce(json({}, 409))
      .mockResolvedValueOnce(json({ host: 'localhost:5081' }));
    await expect(store.ping()).resolves.toBeUndefined();
  });

  it('sends the API key and version headers', async () => {
    fetchMock.mockResolvedValueOnce(json({ host: 'localhost:5081' }));
    await store.ping();
    const headers = (fetchMock.mock.calls[0]?.[1] as RequestInit)
      .headers as Record<string, string>;
    expect(headers['Api-Key']).toBe('local');
    expect(headers['X-Pinecone-API-Version']).toBeTruthy();
  });

  it('maps a connection failure to RagUnavailableError without internals', async () => {
    fetchMock.mockRejectedValue(
      new Error('connect ECONNREFUSED 127.0.0.1:5080'),
    );
    const error = await store.ping().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RagUnavailableError);
    expect((error as RagUnavailableError).dependency).toBe('vector-database');
    expect((error as Error).message).not.toMatch(/ECONNREFUSED|127\.0\.0\.1/);
  });

  describe('after the database was restarted (CA11)', () => {
    it('recreates the index and retries once when the cached index is gone (404)', async () => {
      fetchMock
        .mockResolvedValueOnce(json({ host: 'localhost:5081' })) // describe
        .mockResolvedValueOnce(json({}, 404)) // list on the stale host
        .mockResolvedValueOnce(json({}, 404)) // describe again: index missing
        .mockResolvedValueOnce(json({ host: 'localhost:5082' }, 201)) // create
        .mockResolvedValueOnce(json({ vectors: [] })); // list on the new host
      await store.ping();
      expect(await store.listIds('', 'doc:')).toEqual([]);
      expect(calls().map(([, url]) => url)).toContain(
        'http://localhost:5082/vectors/list?prefix=doc%3A&limit=100',
      );
    });

    it('re-resolves and retries once when the cached host refuses the connection', async () => {
      fetchMock
        .mockResolvedValueOnce(json({ host: 'localhost:5081' })) // describe
        .mockRejectedValueOnce(new Error('connect ECONNREFUSED')) // stale host
        .mockResolvedValueOnce(json({}, 404)) // describe: index lost
        .mockResolvedValueOnce(json({ host: 'localhost:5082' }, 201)) // create
        .mockResolvedValueOnce(json({ vectors: [] })); // list on the new host
      await store.ping();
      expect(await store.listIds('', 'doc:')).toEqual([]);
    });

    it('gives up with RagUnavailableError when the database stays down', async () => {
      fetchMock
        .mockResolvedValueOnce(json({ host: 'localhost:5081' }))
        .mockRejectedValue(new Error('connect ECONNREFUSED'));
      await store.ping();
      await expect(store.listIds('', 'doc:')).rejects.toBeInstanceOf(
        RagUnavailableError,
      );
      // 1 describe + 1 failed call + 1 failed re-resolve: no endless retrying.
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
  });

  it('upserts in small batches so each request stays well under 2 MB', async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        String(url).includes('/indexes')
          ? json({ host: 'localhost:5081' })
          : json({ upsertedCount: 1 }),
      ),
    );
    // Real-sized records: 1536 floats with long digits and ~1 KB of text.
    const records = Array.from({ length: 250 }, (_, i) => ({
      id: `chunk:x#${i}`,
      values: Array.from({ length: 1536 }, () => Math.random() - 0.5),
      metadata: { kind: 'chunk', text: 'é'.repeat(1000) },
    }));
    await store.upsert('', records);

    const bodies = fetchMock.mock.calls
      .filter(([url]) => String(url).endsWith('/vectors/upsert'))
      .map(([, init]) => (init as RequestInit).body as string);
    expect(bodies).toHaveLength(10);
    for (const body of bodies) {
      // The local emulator drops requests above ~2 MB (found in live QA).
      expect(Buffer.byteLength(body)).toBeLessThan(1_500_000);
    }
    expect(bodies.flatMap((b) => JSON.parse(b).vectors)).toHaveLength(250);
  });

  it('throws when an upsert is refused', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ host: 'localhost:5081' }))
      .mockResolvedValueOnce(json({}, 500));
    await expect(
      store.upsert('', [{ id: 'a', values: [1], metadata: {} }]),
    ).rejects.toBeInstanceOf(RagUnavailableError);
  });

  it('paginates list by prefix', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ host: 'localhost:5081' }))
      .mockResolvedValueOnce(
        json({ vectors: [{ id: 'doc:1' }], pagination: { next: 'tok' } }),
      )
      .mockResolvedValueOnce(json({ vectors: [{ id: 'doc:2' }] }));
    expect(await store.listIds('', 'doc:')).toEqual(['doc:1', 'doc:2']);
    expect(String(fetchMock.mock.calls[2]?.[0])).toContain(
      'paginationToken=tok',
    );
  });

  it('lists documents from manifests, newest first, ignoring malformed ones', async () => {
    const manifest = (id: string, createdAt: string) => ({
      id,
      metadata: {
        kind: 'document',
        name: id,
        source: 'text',
        type: 'text',
        sizeBytes: 3,
        chunks: 1,
        createdAt,
      },
    });
    fetchMock
      .mockResolvedValueOnce(json({ host: 'localhost:5081' }))
      .mockResolvedValueOnce(
        json({ vectors: [{ id: 'doc:a' }, { id: 'doc:b' }, { id: 'doc:c' }] }),
      )
      .mockResolvedValueOnce(
        json({
          vectors: {
            'doc:a': manifest('doc:a', '2026-01-01T00:00:00.000Z'),
            'doc:b': manifest('doc:b', '2026-02-01T00:00:00.000Z'),
            'doc:c': { id: 'doc:c', metadata: { kind: 'chunk' } },
          },
        }),
      );
    const documents = await store.listDocuments('');
    expect(documents.map((d) => d.id)).toEqual(['b', 'a']);
  });

  it('counts the vectors in the index', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ host: 'localhost:5081' }))
      .mockResolvedValueOnce(json({ totalVectorCount: 42 }));
    expect(await store.totalVectors()).toBe(42);
  });

  it('deletes ids in batches of 1000', async () => {
    fetchMock.mockImplementation((url: string) =>
      Promise.resolve(
        String(url).includes('/indexes')
          ? json({ host: 'localhost:5081' })
          : json({}),
      ),
    );
    await store.deleteIds(
      '',
      Array.from({ length: 2500 }, (_, i) => `id${i}`),
    );
    expect(
      calls().filter(([, url]) => url.endsWith('/vectors/delete')),
    ).toHaveLength(3);
  });
  describe('namespaces (spec 016)', () => {
    // Resolves the index host, then answers every data call with `data`.
    const ready = (data: unknown = {}) =>
      fetchMock.mockImplementation((url: string) =>
        Promise.resolve(
          String(url).includes('/indexes')
            ? json({ host: 'localhost:5081' })
            : json(data),
        ),
      );
    const dataCalls = () =>
      fetchMock.mock.calls.filter(([url]) => !String(url).includes('/indexes'));
    const bodyOf = (call: unknown[]) =>
      JSON.parse((call[1] as RequestInit).body as string) as Record<
        string,
        unknown
      >;

    it('sends the namespace on upsert, delete and query for a non-empty one', async () => {
      ready({ matches: [] });
      await store.upsert('ns-a', [{ id: 'a', values: [1], metadata: {} }]);
      await store.deleteIds('ns-a', ['a']);
      await store.searchChunks('ns-a', [1], 3);
      const [upsert, del, query] = dataCalls();
      expect(String(upsert?.[0])).toMatch(/\/vectors\/upsert$/);
      expect(bodyOf(upsert!).namespace).toBe('ns-a');
      expect(String(del?.[0])).toMatch(/\/vectors\/delete$/);
      expect(bodyOf(del!).namespace).toBe('ns-a');
      expect(String(query?.[0])).toMatch(/\/query$/);
      expect(bodyOf(query!)).toMatchObject({
        namespace: 'ns-a',
        filter: { kind: { $eq: 'chunk' } },
      });
    });

    it('omits the namespace for the default one, keeping the old request shapes', async () => {
      ready({ matches: [] });
      await store.upsert('', [{ id: 'a', values: [1], metadata: {} }]);
      await store.deleteIds('', ['a']);
      await store.searchChunks('', [1], 3);
      for (const call of dataCalls()) {
        expect(bodyOf(call)).not.toHaveProperty('namespace');
      }
      expect(bodyOf(dataCalls()[0]!)).toEqual({
        vectors: [{ id: 'a', values: [1], metadata: {} }],
      });
    });

    it('lists and fetches inside the namespace, and omits it for the default one', async () => {
      ready({ vectors: [{ id: 'doc:1' }] });
      await store.listIds('ns-a', 'doc:');
      await store.listIds('', 'doc:');
      const [scoped, plain] = dataCalls().map(
        ([url]) => new URL(String(url)).searchParams,
      );
      expect(scoped?.get('namespace')).toBe('ns-a');
      expect(scoped?.get('prefix')).toBe('doc:');
      expect(plain?.has('namespace')).toBe(false);
    });

    it('fetches manifests from the same namespace it listed', async () => {
      fetchMock
        .mockResolvedValueOnce(json({ host: 'localhost:5081' }))
        .mockResolvedValueOnce(json({ vectors: [{ id: 'doc:a' }] })) // list
        .mockResolvedValueOnce(json({ vectors: {} })); // fetch
      await store.listDocuments('ns-a');
      const [list, fetched] = dataCalls();
      expect(new URL(String(list?.[0])).searchParams.get('namespace')).toBe(
        'ns-a',
      );
      const fetchUrl = new URL(String(fetched?.[0]));
      expect(fetchUrl.pathname).toBe('/vectors/fetch');
      expect(fetchUrl.searchParams.get('namespace')).toBe('ns-a');
      expect(fetchUrl.searchParams.getAll('ids')).toEqual(['doc:a']);
    });
  });
});
