import { describe, expect, it, vi } from 'vitest';
import { makeCache } from './cache.fakes.js';

const ACCOUNT = 'acct-a';
const OTHER = 'acct-b';

const origin = (value: unknown) => vi.fn(() => Promise.resolve(value));

describe('CacheService (spec 014)', () => {
  it('serves the second identical call from memory without calling the origin (CA1, CA6)', async () => {
    const { cache, memory, storage } = makeCache();
    const compute = origin({ text: 'hi' });
    const first = await cache.getOrCompute('llm', ACCOUNT, { q: 1 }, compute);
    const storageGets = storage.gets;
    const second = await cache.getOrCompute('llm', ACCOUNT, { q: 1 }, compute);
    expect(first.source).toBe('origin');
    expect(second).toEqual({ value: { text: 'hi' }, source: 'redis' });
    expect(compute).toHaveBeenCalledTimes(1);
    expect(storage.gets).toBe(storageGets);
    expect(memory.sets).toBe(1);
    expect(storage.sets).toBe(1);
  });

  it('does not share entries between different keys or scopes (CA2)', async () => {
    const { cache } = makeCache();
    const compute = origin('x');
    await cache.getOrCompute('llm', ACCOUNT, { model: 'a' }, compute);
    await cache.getOrCompute('llm', ACCOUNT, { model: 'b' }, compute);
    await cache.getOrCompute('rag.search', ACCOUNT, { model: 'a' }, compute);
    expect(compute).toHaveBeenCalledTimes(3);
  });

  it('answers from storage and refills memory when memory lacks the entry (CA7)', async () => {
    const { cache, memory } = makeCache();
    const compute = origin('v');
    await cache.getOrCompute('llm', ACCOUNT, 'k', compute);
    memory.entries.clear();
    const hit = await cache.getOrCompute('llm', ACCOUNT, 'k', compute);
    expect(hit).toEqual({ value: 'v', source: 'postgres' });
    await vi.waitFor(() => expect(memory.entries.size).toBe(1));
    expect(
      (await cache.getOrCompute('llm', ACCOUNT, 'k', compute)).source,
    ).toBe('redis');
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it('works on storage only when Redis is down (CA8)', async () => {
    const { cache, memory } = makeCache();
    memory.down = true;
    const compute = origin('v');
    await cache.getOrCompute('llm', ACCOUNT, 'k', compute);
    const hit = await cache.getOrCompute('llm', ACCOUNT, 'k', compute);
    expect(hit.source).toBe('postgres');
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it('survives a Redis that throws, using storage (CA8)', async () => {
    const { cache, memory } = makeCache();
    const compute = origin('v');
    await cache.getOrCompute('llm', ACCOUNT, 'k', compute);
    memory.failing = true;
    expect(
      (await cache.getOrCompute('llm', ACCOUNT, 'k', compute)).source,
    ).toBe('postgres');
  });

  it('calls the origin when both layers are down or failing (CA9)', async () => {
    const { cache, memory, storage } = makeCache();
    memory.failing = true;
    storage.failing = true;
    const compute = origin('v');
    const result = await cache.getOrCompute('llm', ACCOUNT, 'k', compute);
    expect(result).toEqual({ value: 'v', source: 'origin' });
    memory.failing = false;
    storage.failing = false;
    memory.down = true;
    storage.down = true;
    expect(
      (await cache.getOrCompute('llm', ACCOUNT, 'k', compute)).source,
    ).toBe('origin');
  });

  it('does not return expired entries (CA10)', async () => {
    const { cache, memory, storage } = makeCache();
    const compute = origin('v');
    await cache.getOrCompute('llm', ACCOUNT, 'k', compute);
    memory.now = 61_000; // past the 60 s memory TTL
    expect(
      (await cache.getOrCompute('llm', ACCOUNT, 'k', compute)).source,
    ).toBe('postgres');
    storage.now = 601_000;
    memory.now = 601_000;
    expect(
      (await cache.getOrCompute('llm', ACCOUNT, 'k', compute)).source,
    ).toBe('origin');
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('stores nothing when the origin fails (CA11)', async () => {
    const { cache, memory, storage } = makeCache();
    await expect(
      cache.getOrCompute('llm', ACCOUNT, 'k', () =>
        Promise.reject(new Error('boom')),
      ),
    ).rejects.toThrow('boom');
    expect(memory.sets + storage.sets).toBe(0);
  });

  it('skips results the caller marks as not cacheable (CA11)', async () => {
    const { cache, memory } = makeCache();
    await cache.getOrCompute(
      'llm',
      ACCOUNT,
      'k',
      () => Promise.resolve({ text: '' }),
      {
        cacheable: (v) => v.text.length > 0,
      },
    );
    expect(memory.sets).toBe(0);
  });

  it('skips results larger than the entry limit (CA12)', async () => {
    const { cache, memory } = makeCache({ maxEntryBytes: 20 });
    const result = await cache.getOrCompute(
      'llm',
      ACCOUNT,
      'k',
      origin('x'.repeat(100)),
    );
    expect(result.source).toBe('origin');
    expect(memory.sets).toBe(0);
  });

  it('does nothing when disabled (CA13)', async () => {
    const { cache, memory, storage } = makeCache({ enabled: false });
    const compute = origin('v');
    await cache.getOrCompute('llm', ACCOUNT, 'k', compute);
    await cache.getOrCompute('llm', ACCOUNT, 'k', compute);
    expect(compute).toHaveBeenCalledTimes(2);
    expect(memory.gets + memory.sets + storage.gets + storage.sets).toBe(0);
  });

  it('masks secrets in what is stored and never stores the input in clear (CA17)', async () => {
    const { cache, memory } = makeCache();
    await cache.getOrCompute(
      'llm',
      ACCOUNT,
      { input: 'my password is hunter2' },
      origin({ text: 'use key sk-abc123 and Bearer tok123 ok' }),
    );
    const [id, entry] = [...memory.entries.entries()][0] ?? [];
    expect(entry?.value).not.toContain('sk-abc123');
    expect(entry?.value).not.toContain('tok123');
    expect(JSON.parse(entry?.value ?? '{}')).toEqual({
      text: 'use key sk-*** and Bearer *** ok',
    });
    expect(id).not.toContain('hunter2');
  });

  it('counts hits, misses and writes per layer and scope (CA15)', async () => {
    const { cache } = makeCache();
    const compute = origin('v');
    await cache.getOrCompute('llm', ACCOUNT, 'k', compute);
    await cache.getOrCompute('llm', ACCOUNT, 'k', compute);
    const stats = await cache.snapshot(ACCOUNT);
    expect(stats.scopes.llm.redis).toEqual({ hits: 1, misses: 1 });
    expect(stats.scopes.llm.postgres).toEqual({ hits: 0, misses: 1 });
    expect(stats.scopes.llm.writes).toBe(1);
    expect(stats.scopes['rag.search'].writes).toBe(0);
    expect(stats.layers.postgres).toEqual({ available: true, entries: 1 });
  });

  it('clears one scope or everything from both layers (CA16)', async () => {
    const { cache, memory, storage } = makeCache();
    await cache.getOrCompute('llm', ACCOUNT, 'a', origin(1));
    await cache.getOrCompute('rag.search', ACCOUNT, 'b', origin(2));
    expect(await cache.clear(ACCOUNT, 'rag.search')).toEqual({
      redis: 1,
      postgres: 1,
    });
    expect(memory.entries.size).toBe(1);
    expect(await cache.clear(ACCOUNT)).toEqual({ redis: 1, postgres: 1 });
    expect(storage.entries.size).toBe(0);
    const compute = origin(3);
    await cache.getOrCompute('llm', ACCOUNT, 'a', compute);
    expect(compute).toHaveBeenCalledTimes(1);
  });
  describe('account isolation (spec 016)', () => {
    it('never serves the entries of one account to another, even for identical key parts (CA7)', async () => {
      const { cache, memory, storage } = makeCache();
      const computeA = origin('from-a');
      const computeB = origin('from-b');
      await cache.getOrCompute('llm', ACCOUNT, { q: 1 }, computeA);
      const forB = await cache.getOrCompute('llm', OTHER, { q: 1 }, computeB);
      expect(forB).toEqual({ value: 'from-b', source: 'origin' });
      expect(computeB).toHaveBeenCalledTimes(1);
      // each account then reads back its own entry
      expect(
        await cache.getOrCompute('llm', ACCOUNT, { q: 1 }, computeA),
      ).toEqual({ value: 'from-a', source: 'redis' });
      expect(
        await cache.getOrCompute('llm', OTHER, { q: 1 }, computeB),
      ).toEqual({ value: 'from-b', source: 'redis' });
      expect(memory.entries.size).toBe(2);
      expect(storage.entries.size).toBe(2);
    });

    it('stores entries under the account prefix', async () => {
      const { cache, memory } = makeCache();
      await cache.getOrCompute('llm', ACCOUNT, 'k', origin('v'));
      const [id] = [...memory.entries.keys()];
      expect(id).toMatch(new RegExp(`^llm:${ACCOUNT}:[0-9a-f]{64}$`));
    });

    it('clear(account) removes only that account entries', async () => {
      const { cache, memory, storage } = makeCache();
      await cache.getOrCompute('llm', ACCOUNT, 'k', origin('a'));
      await cache.getOrCompute('llm', OTHER, 'k', origin('b'));
      expect(await cache.clear(ACCOUNT)).toEqual({ redis: 1, postgres: 1 });
      expect(memory.entries.size).toBe(1);
      expect(storage.entries.size).toBe(1);
      const computeB = origin('b2');
      const kept = await cache.getOrCompute('llm', OTHER, 'k', computeB);
      expect(kept).toEqual({ value: 'b', source: 'redis' });
      expect(computeB).not.toHaveBeenCalled();
    });

    it('clear(account, scope) leaves other scopes and other accounts alone', async () => {
      const { cache, memory } = makeCache();
      await cache.getOrCompute('llm', ACCOUNT, 'k', origin('a'));
      await cache.getOrCompute('rag.search', ACCOUNT, 'k', origin('a'));
      await cache.getOrCompute('rag.search', OTHER, 'k', origin('b'));
      expect(await cache.clear(ACCOUNT, 'rag.search')).toEqual({
        redis: 1,
        postgres: 1,
      });
      expect(memory.entries.size).toBe(2);
    });

    it('snapshot(account) only counts that account entries and counters', async () => {
      const { cache } = makeCache();
      const compute = origin('v');
      await cache.getOrCompute('llm', ACCOUNT, 'k', compute);
      await cache.getOrCompute('llm', ACCOUNT, 'k', compute);
      await cache.getOrCompute('llm', OTHER, 'x', origin('o'));
      const stats = await cache.snapshot(ACCOUNT);
      expect(stats.layers.redis.entries).toBe(1);
      expect(stats.layers.postgres.entries).toBe(1);
      expect(stats.scopes.llm.writes).toBe(1);
      expect(stats.scopes.llm.redis).toEqual({ hits: 1, misses: 1 });
      const other = await cache.snapshot(OTHER);
      expect(other.scopes.llm.writes).toBe(1);
      expect(other.scopes.llm.redis).toEqual({ hits: 0, misses: 1 });
      const nobody = await cache.snapshot('acct-c');
      expect(nobody.layers.redis.entries).toBe(0);
      expect(nobody.scopes.llm.writes).toBe(0);
    });

    it.each(['', 'a:b', 'a*', 'a b', '../x', 'a_b'])(
      'rejects the invalid account %j',
      async (account) => {
        const { cache, memory, storage } = makeCache();
        const compute = origin('v');
        await expect(
          cache.getOrCompute('llm', account, 'k', compute),
        ).rejects.toThrow('Invalid cache account');
        await expect(cache.clear(account)).rejects.toThrow(
          'Invalid cache account',
        );
        await expect(cache.snapshot(account)).rejects.toThrow(
          'Invalid cache account',
        );
        expect(compute).not.toHaveBeenCalled();
        expect(memory.sets + storage.sets).toBe(0);
      },
    );

    it('accepts the legacy account and uuids', async () => {
      const { cache } = makeCache();
      const uuid = '99999999-9999-4999-8999-999999999999';
      expect(
        (await cache.getOrCompute('llm', 'legacy', 'k', origin('v'))).source,
      ).toBe('origin');
      expect(
        (await cache.getOrCompute('llm', uuid, 'k', origin('v'))).source,
      ).toBe('origin');
    });
  });
});
