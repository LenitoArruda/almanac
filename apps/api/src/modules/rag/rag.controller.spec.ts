import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RagController } from './rag.controller.js';
import { readRagConfig } from './rag.config.js';
import { FakeEmbedder, FakeVectorStore } from './rag.fakes.js';
import { RagService } from './rag.service.js';

describe('RagController (spec 013)', () => {
  let app: INestApplication;
  let store: FakeVectorStore;
  let embedder: FakeEmbedder;

  beforeEach(async () => {
    store = new FakeVectorStore();
    embedder = new FakeEmbedder();
    const moduleRef = await Test.createTestingModule({
      controllers: [RagController],
      providers: [
        {
          provide: RagService,
          useValue: new RagService(readRagConfig({}), store, embedder),
        },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });
  afterEach(() => app.close());

  it('POST /rag/texts ingests text; GET /rag/documents lists it', async () => {
    const created = await request(app.getHttpServer())
      .post('/rag/texts')
      .send({ title: 'Notes', text: 'hello world' })
      .expect(201);
    expect(created.body).toMatchObject({ name: 'Notes', source: 'text' });
    const list = await request(app.getHttpServer())
      .get('/rag/documents')
      .expect(200);
    expect(list.body).toHaveLength(1);
  });

  it('rejects empty and oversized text with 400 (CA5)', async () => {
    await request(app.getHttpServer())
      .post('/rag/texts')
      .send({ text: '   ' })
      .expect(400);
    await request(app.getHttpServer())
      .post('/rag/texts')
      .send({ text: 'a'.repeat(100_001) })
      .expect(400);
  });

  it('POST /rag/files returns one result per file (CA16)', async () => {
    const res = await request(app.getHttpServer())
      .post('/rag/files')
      .attach('files', Buffer.from('# Hi'), 'a.md')
      .attach('files', Buffer.from('png'), 'b.png')
      .expect(201);
    expect(res.body.results.map((r: { status: string }) => r.status)).toEqual([
      'ingested',
      'rejected',
    ]);
  });

  it('requires at least one file', async () => {
    await request(app.getHttpServer()).post('/rag/files').expect(400);
  });

  it('answers 503 naming the dependency when it is unavailable (CA3)', async () => {
    store.down = true;
    const res = await request(app.getHttpServer())
      .post('/rag/texts')
      .send({ text: 'x' })
      .expect(503);
    expect(res.body).toMatchObject({ dependency: 'vector-database' });
    embedder.configured = false;
    store.down = false;
    const res2 = await request(app.getHttpServer())
      .post('/rag/files')
      .attach('files', Buffer.from('x'), 'a.txt')
      .expect(503);
    expect(res2.body).toMatchObject({ dependency: 'embeddings' });
  });

  it('DELETE /rag/documents/:id answers 204 even when it does not exist (CA12)', async () => {
    await request(app.getHttpServer())
      .delete('/rag/documents/11111111-1111-4111-8111-111111111111')
      .expect(204);
  });
});
