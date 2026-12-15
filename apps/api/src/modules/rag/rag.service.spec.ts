import { beforeEach, describe, expect, it } from 'vitest';
import { readRagConfig } from './rag.config.js';
import { RagCapacityError, RagUnavailableError } from './rag.errors.js';
import { FakeEmbedder, FakeVectorStore } from './rag.fakes.js';
import { RagService, type RagScope } from './rag.service.js';

// The default namespace ('') is where the pre-accounts documents live.
const SCOPE: RagScope = { account: 'legacy', namespace: '' };

const file = (name: string, content: string | Buffer) => ({
  originalname: name,
  buffer: Buffer.isBuffer(content) ? content : Buffer.from(content),
});

describe('RagService (spec 013)', () => {
  let store: FakeVectorStore;
  let embedder: FakeEmbedder;
  let service: RagService;

  beforeEach(() => {
    store = new FakeVectorStore();
    embedder = new FakeEmbedder();
    service = new RagService(readRagConfig({}), store, embedder);
  });

  describe('text', () => {
    it('ingests text and lists it (CA4)', async () => {
      const doc = await service.ingestText(
        SCOPE,
        'Notes',
        'Some knowledge worth keeping.',
      );
      expect(doc).toMatchObject({ name: 'Notes', source: 'text', chunks: 1 });
      await expect(service.list(SCOPE)).resolves.toEqual([doc]);
    });

    it('uses a default title when none is given (CA4)', async () => {
      const doc = await service.ingestText(SCOPE, undefined, 'body');
      expect(doc.name).toMatch(/^Text \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
    });

    it('stores one record per chunk plus the manifest', async () => {
      const text = 'word '.repeat(1000);
      const doc = await service.ingestText(SCOPE, 'Long', text);
      expect(doc.chunks).toBeGreaterThan(1);
      expect(store.records.size).toBe(doc.chunks + 1);
    });
  });

  describe('files', () => {
    it('ingests accepted files and reports each one (CA6, CA16)', async () => {
      const results = await service.ingestFiles(SCOPE, [
        file('a.md', '# A\nhello'),
        file('b.txt', 'world'),
      ]);
      expect(results.map((r) => [r.name, r.status])).toEqual([
        ['a.md', 'ingested'],
        ['b.txt', 'ingested'],
      ]);
      expect(await service.list(SCOPE)).toHaveLength(2);
    });

    it('rejects bad files per file and keeps ingesting the others (CA7)', async () => {
      const big = Buffer.alloc(10 * 1024 * 1024 + 1, 97);
      const results = await service.ingestFiles(SCOPE, [
        file('x.png', 'png'),
        file('empty.txt', ''),
        file('blank.txt', '   '),
        file('big.txt', big),
        file('fake.pdf', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0])),
        file('ok.txt', 'fine'),
      ]);
      expect(results.map((r) => r.status)).toEqual([
        'rejected',
        'rejected',
        'rejected',
        'rejected',
        'rejected',
        'ingested',
      ]);
      expect(await service.list(SCOPE)).toHaveLength(1);
    });

    it('decodes UTF-8 names that multer delivers as latin1', async () => {
      const latin1 = Buffer.from('ação.txt', 'utf8').toString('latin1');
      const [result] = await service.ingestFiles(SCOPE, [
        file(latin1, 'conteúdo'),
      ]);
      expect(result).toMatchObject({ name: 'ação.txt', status: 'ingested' });
    });
  });

  describe('failures', () => {
    it('leaves nothing behind when the database drops mid-ingestion (CA9)', async () => {
      store.failUpsertAfter = 1; // chunks are written, the manifest is not
      await expect(service.ingestText(SCOPE, 'T', 'x')).rejects.toThrow(
        RagUnavailableError,
      );
      expect(store.records.size).toBe(0);
      expect(await service.list(SCOPE)).toEqual([]);
    });

    it('leaves nothing behind when embeddings fail (CA9)', async () => {
      embedder.fail = true;
      const [result] = await service.ingestFiles(SCOPE, [
        file('a.txt', 'hello'),
      ]);
      expect(result).toMatchObject({ status: 'failed' });
      expect(store.records.size).toBe(0);
    });

    it('refuses to exceed the index capacity (CA13)', async () => {
      const small = new RagService(
        { ...readRagConfig({}), maxIndexVectors: 2 },
        store,
        embedder,
      );
      await expect(small.ingestText(SCOPE, 'T', 'x')).resolves.toBeDefined(); // 1 chunk + manifest = 2
      await expect(small.ingestText(SCOPE, 'T2', 'y')).rejects.toThrow(
        RagCapacityError,
      );
      expect(await small.list(SCOPE)).toHaveLength(1);
    });

    it('fails with a clear 503-class error when the database is down (CA3)', async () => {
      store.down = true;
      await expect(service.ingestText(SCOPE, 'T', 'x')).rejects.toMatchObject({
        dependency: 'vector-database',
      });
      await expect(
        service.ingestFiles(SCOPE, [file('a.txt', 'x')]),
      ).rejects.toThrow(RagUnavailableError);
    });

    it('fails when the embeddings provider is not configured (CA3)', async () => {
      embedder.configured = false;
      await expect(service.ingestText(SCOPE, 'T', 'x')).rejects.toMatchObject({
        dependency: 'embeddings',
      });
    });
  });

  describe('list and remove', () => {
    it('lists newest first and is empty without documents (CA10)', async () => {
      expect(await service.list(SCOPE)).toEqual([]);
      const first = await service.ingestText(SCOPE, 'First', 'a');
      await new Promise((r) => setTimeout(r, 5));
      const second = await service.ingestText(SCOPE, 'Second', 'b');
      expect((await service.list(SCOPE)).map((d) => d.id)).toEqual([
        second.id,
        first.id,
      ]);
    });

    it('shows an empty list after the database loses its data (CA11)', async () => {
      await service.ingestText(SCOPE, 'T', 'x');
      store.wipe();
      expect(await service.list(SCOPE)).toEqual([]);
      await expect(
        service.ingestText(SCOPE, 'Again', 'y'),
      ).resolves.toBeDefined();
    });

    it('removes every record of a document and is idempotent (CA12)', async () => {
      const keep = await service.ingestText(SCOPE, 'Keep', 'keep');
      const doc = await service.ingestText(SCOPE, 'Drop', 'word '.repeat(1000));
      await service.remove(SCOPE, doc.id);
      expect((await service.list(SCOPE)).map((d) => d.id)).toEqual([keep.id]);
      expect([...store.records.keys()].some((id) => id.includes(doc.id))).toBe(
        false,
      );
      await expect(service.remove(SCOPE, doc.id)).resolves.toBeUndefined();
      await expect(
        service.remove(SCOPE, 'not-a-uuid'),
      ).resolves.toBeUndefined();
    });
  });

  describe('tool support (CA18-CA21)', () => {
    it('lists sources as metadata only (CA20)', async () => {
      expect(await service.listSources(SCOPE)).toEqual([]);
      const doc = await service.ingestText(SCOPE, 'Guide', 'secret body');
      const sources = await service.listSources(SCOPE);
      expect(sources).toEqual([
        { id: doc.id, title: 'Guide', kind: 'text', chunkCount: 1 },
      ]);
      expect(JSON.stringify(sources)).not.toContain('secret body');
    });

    it('returns ranked chunks with title and source id, never manifests (CA18, CA21)', async () => {
      const a = await service.ingestText(SCOPE, 'Alpha', 'short');
      await service.ingestText(
        SCOPE,
        'Beta',
        'a much longer text than the first one',
      );
      const hits = await service.search(SCOPE, 'short', 5);
      expect(hits.length).toBe(2);
      expect(
        hits.every((h) => h.text !== undefined && h.title && h.sourceId),
      ).toBe(true);
      expect(hits[0]).toMatchObject({ sourceId: a.id, title: 'Alpha' });
      expect(hits[0]!.score).toBeGreaterThanOrEqual(hits[1]!.score);
    });

    it('respects topK limits and returns [] for an empty base (CA18, CA19)', async () => {
      expect(await service.search(SCOPE, 'anything')).toEqual([]);
      await service.ingestText(SCOPE, 'A', 'one');
      await service.ingestText(SCOPE, 'B', 'two two');
      await service.ingestText(SCOPE, 'C', 'three three three');
      expect(await service.search(SCOPE, 'x', 2)).toHaveLength(2);
      expect(await service.search(SCOPE, 'x', 99)).toHaveLength(3);
    });

    it('does not return chunks of removed documents (CA18)', async () => {
      const doc = await service.ingestText(SCOPE, 'Gone', 'text');
      await service.remove(SCOPE, doc.id);
      expect(await service.search(SCOPE, 'text')).toEqual([]);
    });

    it('fails when a dependency is unavailable (CA19)', async () => {
      store.down = true;
      await expect(service.search(SCOPE, 'x')).rejects.toThrow(
        RagUnavailableError,
      );
      store.down = false;
      embedder.configured = false;
      await expect(service.search(SCOPE, 'x')).rejects.toThrow(
        RagUnavailableError,
      );
    });
  });
  describe('account isolation (spec 016)', () => {
    const A: RagScope = { account: 'acct-a', namespace: 'ns-a' };
    const B: RagScope = { account: 'acct-b', namespace: 'ns-b' };

    it('keeps the documents of an account in its own namespace (CA7)', async () => {
      const doc = await service.ingestText(A, 'Mine', 'secret of account a');
      expect(store.in('ns-a').has(`doc:${doc.id}`)).toBe(true);
      expect(store.in('ns-b').size).toBe(0);
      expect(store.records.size).toBe(0);
    });

    it('does not list, source or search the documents of another account (CA7, CA8)', async () => {
      await service.ingestText(A, 'Mine', 'secret of account a');
      expect(await service.list(B)).toEqual([]);
      expect(await service.listSources(B)).toEqual([]);
      expect(await service.search(B, 'secret')).toEqual([]);
      expect(await service.list(A)).toHaveLength(1);
      expect(await service.search(A, 'secret')).toHaveLength(1);
    });

    it('lists each account only its own documents', async () => {
      const a = await service.ingestText(A, 'Doc A', 'aaa');
      const b = await service.ingestText(B, 'Doc B', 'bbb');
      expect((await service.list(A)).map((d) => d.id)).toEqual([a.id]);
      expect((await service.list(B)).map((d) => d.id)).toEqual([b.id]);
      const hits = await service.search(B, 'aaa', 10);
      expect(hits.map((h) => h.sourceId)).toEqual([b.id]);
    });

    it('does not remove a document of another account, still succeeding (CA9)', async () => {
      const doc = await service.ingestText(A, 'Mine', 'secret of account a');
      const before = store.in('ns-a').size;
      await expect(service.remove(B, doc.id)).resolves.toBeUndefined();
      expect(store.in('ns-a').size).toBe(before);
      expect((await service.list(A)).map((d) => d.id)).toEqual([doc.id]);
      await service.remove(A, doc.id);
      expect(await service.list(A)).toEqual([]);
    });

    it('ingestFiles writes into the scope namespace', async () => {
      const [result] = await service.ingestFiles(B, [file('a.txt', 'hello')]);
      expect(result).toMatchObject({ status: 'ingested' });
      expect(await service.list(A)).toEqual([]);
      expect(await service.list(B)).toHaveLength(1);
    });
  });
});
