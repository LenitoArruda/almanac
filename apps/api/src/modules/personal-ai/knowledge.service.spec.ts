import { describe, expect, it } from 'vitest';
import { vectorNamespace } from './knowledge.service.js';
import {
  ACCOUNT_A,
  ACCOUNT_B,
  buildPersonalAi,
} from './personal-ai.testing.js';

describe('KnowledgeService', () => {
  it('saves in chunks (PostgreSQL) and indexes them in the account namespace (CA11)', async () => {
    const { knowledge, store, vectors } = buildPersonalAi();
    const result = await knowledge.save(ACCOUNT_A, {
      title: 'Contract X',
      text: 'The contract X renews every March.',
    });
    expect(result).toEqual({ chunks: 1, indexed: true });
    expect(await store.listChunks(ACCOUNT_A)).toHaveLength(1);
    expect(vectors.in(vectorNamespace(ACCOUNT_A)).size).toBe(1);
    expect(vectors.in(vectorNamespace(ACCOUNT_B)).size).toBe(0);
  });

  it('finds the saved text with a related question', async () => {
    const { knowledge } = buildPersonalAi();
    await knowledge.save(ACCOUNT_A, {
      title: 'Contract X',
      text: 'The contract X renews every March.',
    });
    const { hits, degraded } = await knowledge.search(
      ACCOUNT_A,
      'when does the contract renew?',
    );
    expect(degraded).toBe(false);
    expect(hits[0]?.text).toContain('renews every March');
  });

  it('rebuilds the index from PostgreSQL after the vector database lost its data (CA12)', async () => {
    const { knowledge, vectors } = buildPersonalAi();
    await knowledge.save(ACCOUNT_A, {
      title: 'Note',
      text: 'Remember the Orion launch date is May 4.',
    });
    vectors.wipe();
    const { hits } = await knowledge.search(ACCOUNT_A, 'Orion launch date');
    expect(hits).toHaveLength(1);
    expect(vectors.in(vectorNamespace(ACCOUNT_A)).size).toBe(1);
  });

  it('falls back to text search when the semantic search is unavailable (CA12)', async () => {
    const { knowledge, vectors, embedder } = buildPersonalAi();
    await knowledge.save(ACCOUNT_A, {
      title: 'Note',
      text: 'The Orion launch date is May 4.',
    });
    embedder.fail = true;
    vectors.down = true;
    const result = await knowledge.search(ACCOUNT_A, 'orion launch');
    expect(result.degraded).toBe(true);
    expect(result.hits[0]?.text).toContain('Orion');
  });

  it('keeps the text when indexing fails', async () => {
    const { knowledge, store, embedder } = buildPersonalAi();
    embedder.fail = true;
    const result = await knowledge.save(ACCOUNT_A, {
      title: 'Note',
      text: 'Some text to keep.',
    });
    expect(result.indexed).toBe(false);
    expect(await store.listChunks(ACCOUNT_A)).toHaveLength(1);
  });

  it('forgets a title everywhere, and a stale index never brings it back (CA10)', async () => {
    const { knowledge, store, vectors } = buildPersonalAi();
    await knowledge.save(ACCOUNT_A, {
      title: 'Secret plan',
      text: 'The plan is to launch in May.',
    });
    // Simulate an index that kept the vectors although the rows are gone.
    const keep = new Map(vectors.in(vectorNamespace(ACCOUNT_A)));
    expect(await knowledge.forget(ACCOUNT_A, 'secret plan')).toBe(1);
    expect(await store.listChunks(ACCOUNT_A)).toHaveLength(0);
    for (const [id, record] of keep)
      vectors.in(vectorNamespace(ACCOUNT_A)).set(id, record);
    const { hits } = await knowledge.search(ACCOUNT_A, 'launch plan');
    expect(hits).toHaveLength(0);
  });

  it('never shows another account its chunks (CA24)', async () => {
    const { knowledge } = buildPersonalAi();
    await knowledge.save(ACCOUNT_A, {
      title: 'Private',
      text: 'A private note about Orion.',
    });
    expect((await knowledge.search(ACCOUNT_B, 'Orion')).hits).toHaveLength(0);
  });
});
