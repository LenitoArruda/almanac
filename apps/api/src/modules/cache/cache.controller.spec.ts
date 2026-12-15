import { BadRequestException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import type { AccountPrincipal } from '../auth/auth.types.js';
import { CacheController } from './cache.controller.js';
import { makeCache } from './cache.fakes.js';

const account: AccountPrincipal = {
  id: 'acct-a',
  email: 'a@example.com',
  ragNamespace: 'ns-a',
};
const other: AccountPrincipal = {
  id: 'acct-b',
  email: 'b@example.com',
  ragNamespace: 'ns-b',
};

describe('CacheController (spec 014, CA15-CA16)', () => {
  it('reports stats', async () => {
    const { cache } = makeCache();
    await cache.getOrCompute('llm', account.id, 'k', () =>
      Promise.resolve('v'),
    );
    const stats = await new CacheController(cache).stats(account);
    expect(stats.enabled).toBe(true);
    expect(stats.scopes.llm.writes).toBe(1);
  });

  it('clears everything or one scope and rejects unknown scopes', async () => {
    const { cache } = makeCache();
    const controller = new CacheController(cache);
    await cache.getOrCompute('llm', account.id, 'k', () =>
      Promise.resolve('v'),
    );
    expect(await controller.clear(account, { scope: 'rag.search' })).toEqual({
      removed: { redis: 0, postgres: 0 },
    });
    expect(await controller.clear(account, {})).toEqual({
      removed: { redis: 1, postgres: 1 },
    });
    await expect(
      controller.clear(account, { scope: 'nope' }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('only reports and clears the cache of the authenticated account (spec 016)', async () => {
    const { cache } = makeCache();
    const controller = new CacheController(cache);
    await cache.getOrCompute('llm', account.id, 'k', () =>
      Promise.resolve('a'),
    );
    await cache.getOrCompute('llm', other.id, 'k', () => Promise.resolve('b'));

    const stats = await controller.stats(other);
    expect(stats.layers.redis.entries).toBe(1);

    expect(await controller.clear(account, {})).toEqual({
      removed: { redis: 1, postgres: 1 },
    });
    // the other account's entries survive
    expect((await controller.stats(other)).layers.redis.entries).toBe(1);
    expect((await controller.stats(account)).layers.redis.entries).toBe(0);
  });
});
