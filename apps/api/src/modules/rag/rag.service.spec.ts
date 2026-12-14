import { beforeEach, describe, expect, it } from 'vitest';
import { readRagConfig } from './rag.config.js';
import { RagCapacityError, RagUnavailableError } from './rag.errors.js';
import { FakeEmbedder, FakeVectorStore } from './rag.fakes.js';
import { RagService } from './rag.service.js';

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
        'Notes',
        'Some knowledge worth keeping.',
      );
      expect(doc).toMatchObject({ name: 'Notes', source: 'text', chunks: 1 });
      await expect(service.list()).resolves.toEqual([doc]);
    });

    it('uses a default title when none is given (CA4)', async () => {
      const doc = await service.ingestText(undefined, 'body');
      expect(doc.name).toMatch(/^Text \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC$/);
    });

    it('stores one record per chunk plus the manifest', async () => {
      const text = 'word '.repeat(1000);
      const doc = await service.ingestText('Long', text);
      expect(doc.chunks).toBeGreaterThan(1);
      expect(store.records.size).toBe(doc.chunks + 1);
    });
  });

  describe('files', () => {
    it('ingests accepted files and reports each one (CA6, CA16)', async () => {
      const results = await service.ingestFiles([
        file('a.md', '# A\nhello'),
        file('b.txt', 'world'),
      ]);
      expect(results.map((r) => [r.name, r.status])).toEqual([
        ['a.md', 'ingested'],
        ['b.txt', 'ingested'],
      ]);
      expect(await service.list()).toHaveLength(2);
    });

    it('rejects bad files per file and keeps ingesting the others (CA7)', async () => {
      const big = Buffer.alloc(10 * 1024 * 1024 + 1, 97);
      const results = await service.ingestFiles([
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
      expect(await service.list()).toHaveLength(1);
    });

    it('decodes UTF-8 names that multer delivers as latin1', async () => {
      const latin1 = Buffer.from('ação.txt', 'utf8').toString('latin1');
      const [result] = await service.ingestFiles([file(latin1, 'conteúdo')]);
      expect(result).toMatchObject({ name: 'ação.txt', status: 'ingested' });
    });
  });

  describe('failures', () => {
    it('leaves nothing behind when the database drops mid-ingestion (CA9)', async () => {
      store.failUpsertAfter = 1; // chunks are written, the manifest is not
      await expect(service.ingestText('T', 'x')).rejects.toThrow(
        RagUnavailableError,
      );
      expect(store.records.size).toBe(0);
      expect(await service.list()).toEqual([]);
    });

    it('leaves nothing behind when embeddings fail (CA9)', async () => {
      embedder.fail = true;
      const [result] = await service.ingestFiles([file('a.txt', 'hello')]);
      expect(result).toMatchObject({ status: 'failed' });
      expect(store.records.size).toBe(0);
    });

    it('refuses to exceed the index capacity (CA13)', async () => {
      const small = new RagService(
        { ...readRagConfig({}), maxIndexVectors: 2 },
        store,
        embedder,
      );
      await expect(small.ingestText('T', 'x')).resolves.toBeDefined(); // 1 chunk + manifest = 2
      await expect(small.ingestText('T2', 'y')).rejects.toThrow(
        RagCapacityError,
      );
      expect(await small.list()).toHaveLength(1);
    });

    it('fails with a clear 503-class error when the database is down (CA3)', async () => {
      store.down = true;
      await expect(service.ingestText('T', 'x')).rejects.toMatchObject({
        dependency: 'vector-database',
      });
      await expect(service.ingestFiles([file('a.txt', 'x')])).rejects.toThrow(
        RagUnavailableError,
      );
    });

    it('fails when the embeddings provider is not configured (CA3)', async () => {
      embedder.configured = false;
      await expect(service.ingestText('T', 'x')).rejects.toMatchObject({
        dependency: 'embeddings',
      });
    });
  });

  describe('list and remove', () => {
    it('lists newest first and is empty without documents (CA10)', async () => {
      expect(await service.list()).toEqual([]);
      const first = await service.ingestText('First', 'a');
      await new Promise((r) => setTimeout(r, 5));
      const second = await service.ingestText('Second', 'b');
      expect((await service.list()).map((d) => d.id)).toEqual([
        second.id,
        first.id,
      ]);
    });

    it('shows an empty list after the database loses its data (CA11)', async () => {
      await service.ingestText('T', 'x');
      store.wipe();
      expect(await service.list()).toEqual([]);
      await expect(service.ingestText('Again', 'y')).resolves.toBeDefined();
    });

    it('removes every record of a document and is idempotent (CA12)', async () => {
      const keep = await service.ingestText('Keep', 'keep');
      const doc = await service.ingestText('Drop', 'word '.repeat(1000));
      await service.remove(doc.id);
      expect((await service.list()).map((d) => d.id)).toEqual([keep.id]);
      expect([...store.records.keys()].some((id) => id.includes(doc.id))).toBe(
        false,
      );
      await expect(service.remove(doc.id)).resolves.toBeUndefined();
      await expect(service.remove('not-a-uuid')).resolves.toBeUndefined();
    });
  });

  describe('tool support (CA18-CA21)', () => {
    it('lists sources as metadata only (CA20)', async () => {
      expect(await service.listSources()).toEqual([]);
      const doc = await service.ingestText('Guide', 'secret body');
      const sources = await service.listSources();
      expect(sources).toEqual([
        { id: doc.id, title: 'Guide', kind: 'text', chunkCount: 1 },
      ]);
      expect(JSON.stringify(sources)).not.toContain('secret body');
    });

    it('returns ranked chunks with title and source id, never manifests (CA18, CA21)', async () => {
      const a = await service.ingestText('Alpha', 'short');
      await service.ingestText('Beta', 'a much longer text than the first one');
      const hits = await service.search('short', 5);
      expect(hits.length).toBe(2);
      expect(
        hits.every((h) => h.text !== undefined && h.title && h.sourceId),
      ).toBe(true);
      expect(hits[0]).toMatchObject({ sourceId: a.id, title: 'Alpha' });
      expect(hits[0]!.score).toBeGreaterThanOrEqual(hits[1]!.score);
    });

    it('respects topK limits and returns [] for an empty base (CA18, CA19)', async () => {
      expect(await service.search('anything')).toEqual([]);
      await service.ingestText('A', 'one');
      await service.ingestText('B', 'two two');
      await service.ingestText('C', 'three three three');
      expect(await service.search('x', 2)).toHaveLength(2);
      expect(await service.search('x', 99)).toHaveLength(3);
    });

    it('does not return chunks of removed documents (CA18)', async () => {
      const doc = await service.ingestText('Gone', 'text');
      await service.remove(doc.id);
      expect(await service.search('text')).toEqual([]);
    });

    it('fails when a dependency is unavailable (CA19)', async () => {
      store.down = true;
      await expect(service.search('x')).rejects.toThrow(RagUnavailableError);
      store.down = false;
      embedder.configured = false;
      await expect(service.search('x')).rejects.toThrow(RagUnavailableError);
    });
  });
});
