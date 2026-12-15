import { describe, expect, it, vi } from 'vitest';
import { makeCache } from './cache.fakes.js';

const origin = (value: unknown) => vi.fn(() => Promise.resolve(value));

describe('CacheService (spec 014)', () => {
  it('serves the second identical call from memory without calling the origin (CA1, CA6)', async () => {
    const { cache, memory, storage } = makeCache();
    const compute = origin({ text: 'hi' });
    const first = await cache.getOrCompute('llm', { q: 1 }, compute);
    const storageGets = storage.gets;
    const second = await cache.getOrCompute('llm', { q: 1 }, compute);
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
    await cache.getOrCompute('llm', { model: 'a' }, compute);
    await cache.getOrCompute('llm', { model: 'b' }, compute);
    await cache.getOrCompute('rag.search', { model: 'a' }, compute);
    expect(compute).toHaveBeenCalledTimes(3);
  });

  it('answers from storage and refills memory when memory lacks the entry (CA7)', async () => {
    const { cache, memory } = makeCache();
    const compute = origin('v');
    await cache.getOrCompute('llm', 'k', compute);
    memory.entries.clear();
    const hit = await cache.getOrCompute('llm', 'k', compute);
    expect(hit).toEqual({ value: 'v', source: 'postgres' });
    await vi.waitFor(() => expect(memory.entries.size).toBe(1));
    expect((await cache.getOrCompute('llm', 'k', compute)).source).toBe(
      'redis',
    );
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it('works on storage only when Redis is down (CA8)', async () => {
    const { cache, memory } = makeCache();
    memory.down = true;
    const compute = origin('v');
    await cache.getOrCompute('llm', 'k', compute);
    const hit = await cache.getOrCompute('llm', 'k', compute);
    expect(hit.source).toBe('postgres');
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it('survives a Redis that throws, using storage (CA8)', async () => {
    const { cache, memory } = makeCache();
    const compute = origin('v');
    await cache.getOrCompute('llm', 'k', compute);
    memory.failing = true;
    expect((await cache.getOrCompute('llm', 'k', compute)).source).toBe(
      'postgres',
    );
  });

  it('calls the origin when both layers are down or failing (CA9)', async () => {
    const { cache, memory, storage } = makeCache();
    memory.failing = true;
    storage.failing = true;
    const compute = origin('v');
    const result = await cache.getOrCompute('llm', 'k', compute);
    expect(result).toEqual({ value: 'v', source: 'origin' });
    memory.failing = false;
    storage.failing = false;
    memory.down = true;
    storage.down = true;
    expect((await cache.getOrCompute('llm', 'k', compute)).source).toBe(
      'origin',
    );
  });

  it('does not return expired entries (CA10)', async () => {
    const { cache, memory, storage } = makeCache();
    const compute = origin('v');
    await cache.getOrCompute('llm', 'k', compute);
    memory.now = 61_000; // past the 60 s memory TTL
    expect((await cache.getOrCompute('llm', 'k', compute)).source).toBe(
      'postgres',
    );
    storage.now = 601_000;
    memory.now = 601_000;
    expect((await cache.getOrCompute('llm', 'k', compute)).source).toBe(
      'origin',
    );
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('stores nothing when the origin fails (CA11)', async () => {
    const { cache, memory, storage } = makeCache();
    await expect(
      cache.getOrCompute('llm', 'k', () => Promise.reject(new Error('boom'))),
    ).rejects.toThrow('boom');
    expect(memory.sets + storage.sets).toBe(0);
  });

  it('skips results the caller marks as not cacheable (CA11)', async () => {
    const { cache, memory } = makeCache();
    await cache.getOrCompute('llm', 'k', () => Promise.resolve({ text: '' }), {
      cacheable: (v) => v.text.length > 0,
    });
    expect(memory.sets).toBe(0);
  });

  it('skips results larger than the entry limit (CA12)', async () => {
    const { cache, memory } = makeCache({ maxEntryBytes: 20 });
    const result = await cache.getOrCompute(
      'llm',
      'k',
      origin('x'.repeat(100)),
    );
    expect(result.source).toBe('origin');
    expect(memory.sets).toBe(0);
  });

  it('does nothing when disabled (CA13)', async () => {
    const { cache, memory, storage } = makeCache({ enabled: false });
    const compute = origin('v');
    await cache.getOrCompute('llm', 'k', compute);
    await cache.getOrCompute('llm', 'k', compute);
    expect(compute).toHaveBeenCalledTimes(2);
    expect(memory.gets + memory.sets + storage.gets + storage.sets).toBe(0);
  });

  it('masks secrets in what is stored and never stores the input in clear (CA17)', async () => {
    const { cache, memory } = makeCache();
    await cache.getOrCompute(
      'llm',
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
    await cache.getOrCompute('llm', 'k', compute);
    await cache.getOrCompute('llm', 'k', compute);
    const stats = await cache.snapshot();
    expect(stats.scopes.llm.redis).toEqual({ hits: 1, misses: 1 });
    expect(stats.scopes.llm.postgres).toEqual({ hits: 0, misses: 1 });
    expect(stats.scopes.llm.writes).toBe(1);
    expect(stats.scopes['rag.search'].writes).toBe(0);
    expect(stats.layers.postgres).toEqual({ available: true, entries: 1 });
  });

  it('clears one scope or everything from both layers (CA16)', async () => {
    const { cache, memory, storage } = makeCache();
    await cache.getOrCompute('llm', 'a', origin(1));
    await cache.getOrCompute('rag.search', 'b', origin(2));
    expect(await cache.clear('rag.search')).toEqual({ redis: 1, postgres: 1 });
    expect(memory.entries.size).toBe(1);
    expect(await cache.clear()).toEqual({ redis: 1, postgres: 1 });
    expect(storage.entries.size).toBe(0);
    const compute = origin(3);
    await cache.getOrCompute('llm', 'a', compute);
    expect(compute).toHaveBeenCalledTimes(1);
  });
});
