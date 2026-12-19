import {
  type INestApplication,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditService } from './audit.service.js';
import { PERSONAL_AI_CONFIG } from './personal-ai.config.js';
import { PersonalAiController } from './personal-ai.controller.js';
import { PersonalAiGuard } from './personal-ai.guard.js';
import { PersonalAiService } from './personal-ai.service.js';
import {
  answer,
  buildPersonalAi,
  ACCOUNT_A,
  ACCOUNT_B,
} from './personal-ai.testing.js';
import { MemoryService } from './memory.service.js';

/** Stands in for the real AuthGuard: the account comes from a test header. */
@Injectable()
class FakeAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string>; account?: unknown }>();
    const id = req.headers['x-account'];
    if (id) req.account = { id, email: `${id}@example.com`, ragNamespace: id };
    return true;
  }
}

const parseSse = (text: string) =>
  text
    .split('\n\n')
    .filter((block) => block.trim())
    .map(
      (block) =>
        JSON.parse(
          block
            .split('\n')
            .find((l) => l.startsWith('data: '))!
            .slice(6),
        ) as { type: string; text?: string; code?: string },
    );

describe('PersonalAiController', () => {
  let app: INestApplication;
  let env: ReturnType<typeof buildPersonalAi>;
  const http = () => app.getHttpServer() as App;

  beforeAll(async () => {
    env = buildPersonalAi({ accounts: [ACCOUNT_A] });
    const moduleRef = await Test.createTestingModule({
      controllers: [PersonalAiController],
      providers: [
        PersonalAiGuard,
        { provide: APP_GUARD, useClass: FakeAuthGuard },
        { provide: PERSONAL_AI_CONFIG, useValue: env.config },
        { provide: PersonalAiService, useValue: env.service },
        { provide: MemoryService, useValue: env.memory },
        { provide: AuditService, useValue: env.audit },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });
  afterAll(() => app.close());

  it('says who may use it (CA2)', async () => {
    expect(
      (
        await request(http())
          .get('/personal-ai/status')
          .set('x-account', ACCOUNT_A)
      ).body,
    ).toEqual({ available: true });
    expect(
      (
        await request(http())
          .get('/personal-ai/status')
          .set('x-account', ACCOUNT_B)
      ).body,
    ).toEqual({ available: false });
  });

  it('hides every other route from an account that is not authorized (CA2)', async () => {
    const asB = (path: string, method: 'get' | 'post' = 'get') =>
      request(http())[method](path).set('x-account', ACCOUNT_B);
    expect((await asB('/personal-ai/memories')).status).toBe(404);
    expect((await asB('/personal-ai/audit')).status).toBe(404);
    expect(
      (await asB('/personal-ai/messages', 'post').send({ input: 'hi there' }))
        .status,
    ).toBe(404);
    expect((await asB('/personal-ai/voice', 'post')).status).toBe(404);
  });

  it('streams a text answer as server-sent events (CA3)', async () => {
    env.model.replies = [answer('Hello from the personal agent.')];
    const response = await request(http())
      .post('/personal-ai/messages')
      .set('x-account', ACCOUNT_A)
      .send({ input: 'hello agent' });
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/event-stream');
    const events = parseSse(response.text);
    expect(events.map((e) => e.type)).toEqual(['thinking', 'chunk', 'done']);
    expect(events[1]?.text).toBe('Hello from the personal agent.');
  });

  it('answers 400 for a malformed message before opening a stream', async () => {
    const response = await request(http())
      .post('/personal-ai/messages')
      .set('x-account', ACCOUNT_A)
      .send({ input: '' });
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('invalid_request');
  });

  it('sends a recoverable error event for a blocked prompt (CA19)', async () => {
    const response = await request(http())
      .post('/personal-ai/messages')
      .set('x-account', ACCOUNT_A)
      .send({ input: 'my key is sk-abcdefghijklmnopqrstuvwxyz123456' });
    expect(parseSse(response.text).at(-1)).toMatchObject({
      type: 'error',
      code: 'blocked',
    });
  });

  it('answers a voice message with transcript, text and audio (CA16)', async () => {
    env.model.replies = [answer('Three agents.')];
    const response = await request(http())
      .post('/personal-ai/voice')
      .set('x-account', ACCOUNT_A)
      .field('durationSeconds', '3')
      .field('history', JSON.stringify([{ role: 'user', content: 'earlier' }]))
      .attach('audio', Buffer.from('audio-bytes'), {
        filename: 'voice.webm',
        contentType: 'audio/webm',
      });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      transcript: 'what is the status of my agents',
      text: 'Three agents.',
      mime: 'audio/mpeg',
    });
    expect(typeof response.body.audio).toBe('string');
  });

  it('answers voice errors as JSON with a code (CA18)', async () => {
    const missing = await request(http())
      .post('/personal-ai/voice')
      .set('x-account', ACCOUNT_A);
    expect(missing.status).toBe(400);
    expect(missing.body.code).toBe('audio_invalid');
    const tooLong = await request(http())
      .post('/personal-ai/voice')
      .set('x-account', ACCOUNT_A)
      .field('durationSeconds', '999')
      .attach('audio', Buffer.from('a'), {
        filename: 'v.webm',
        contentType: 'audio/webm',
      });
    expect(tooLong.status).toBe(413);
    expect(tooLong.body.code).toBe('audio_too_large');
    const badHistory = await request(http())
      .post('/personal-ai/voice')
      .set('x-account', ACCOUNT_A)
      .field('history', '{nope')
      .attach('audio', Buffer.from('a'), {
        filename: 'v.webm',
        contentType: 'audio/webm',
      });
    expect(badHistory.status).toBe(400);
  });

  it('lists, edits and deletes memories (CA10)', async () => {
    const saved = await env.memory.remember(ACCOUNT_A, {
      category: 'preference',
      content: 'Use metric units',
      origin: 'user',
    });
    const list = await request(http())
      .get('/personal-ai/memories')
      .set('x-account', ACCOUNT_A);
    expect(
      list.body.memories.map((m: { content: string }) => m.content),
    ).toContain('Use metric units');

    const edit = await request(http())
      .patch(`/personal-ai/memories/${saved!.id}`)
      .set('x-account', ACCOUNT_A)
      .send({ content: 'Use imperial units' });
    expect(edit.status).toBe(200);
    expect(edit.body.content).toBe('Use imperial units');

    const sensitive = await request(http())
      .patch(`/personal-ai/memories/${saved!.id}`)
      .set('x-account', ACCOUNT_A)
      .send({ content: 'card 4111 1111 1111 1111' });
    expect(sensitive.status).toBe(400);

    expect(
      (
        await request(http())
          .delete(`/personal-ai/memories/${saved!.id}`)
          .set('x-account', ACCOUNT_A)
      ).status,
    ).toBe(204);
    expect(
      (
        await request(http())
          .delete(`/personal-ai/memories/${saved!.id}`)
          .set('x-account', ACCOUNT_A)
      ).status,
    ).toBe(404);
  });

  it('lists the audit log (CA22)', async () => {
    await env.audit.record(ACCOUNT_A, 'web_fetch', 'ok', 'https://example.com');
    const response = await request(http())
      .get('/personal-ai/audit')
      .set('x-account', ACCOUNT_A);
    expect(response.body.entries[0]).toMatchObject({
      kind: 'web_fetch',
      outcome: 'ok',
      summary: 'https://example.com',
    });
  });
});
