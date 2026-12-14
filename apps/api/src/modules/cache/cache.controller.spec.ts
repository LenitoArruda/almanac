import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { CacheController } from './cache.controller.js';
import { makeCache } from './cache.fakes.js';

describe('CacheController (spec 014, CA15-CA16)', () => {
  it('reports stats', async () => {
    const { cache } = makeCache();
    await cache.getOrCompute('llm', 'k', () => Promise.resolve('v'));
    const stats = await new CacheController(cache).stats();
    expect(stats.enabled).toBe(true);
    expect(stats.scopes.llm.writes).toBe(1);
  });

  it('clears everything or one scope and rejects unknown scopes', async () => {
    const { cache } = makeCache();
    const controller = new CacheController(cache);
    await cache.getOrCompute('llm', 'k', () => Promise.resolve('v'));
    expect(await controller.clear({ scope: 'rag.search' })).toEqual({
      removed: { redis: 0, postgres: 0 },
    });
    expect(await controller.clear({})).toEqual({
      removed: { redis: 1, postgres: 1 },
    });
    await expect(controller.clear({ scope: 'nope' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});
