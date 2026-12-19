import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  answer,
  tool,
} from '../src/modules/personal-ai/personal-ai.testing.js';
import {
  createApiKey,
  createEvalApp,
  signUpAndLogin,
  type EvalApp,
} from './harness.js';

// Spec 042: the Personal AI behind the real guards. The model, the database role,
// the web and the voice provider are simulated; everything else is the real application.
const parseSse = (text: string) =>
  text
    .split('\n\n')
    .filter((block) => block.trim())
    .map(
      (block) =>
        JSON.parse(
          (
            block.split('\n').find((l) => l.startsWith('data: ')) ?? 'data: {}'
          ).slice(6),
        ) as { type: string; text?: string; code?: string },
    );

describe('personal ai', () => {
  let env: EvalApp;
  let owner: { cookie: string; id: string };
  let other: { cookie: string; id: string };

  beforeAll(async () => {
    env = await createEvalApp({ personalAiAccounts: ['owner@example.com'] });
    owner = await signUpAndLogin(env, 'owner@example.com');
    other = await signUpAndLogin(env, 'other@example.com');
  });
  afterAll(() => env.close());

  const post = (path: string, who = owner) =>
    request(env.http()).post(path).set('Cookie', who.cookie);
  const get = (path: string, who = owner) =>
    request(env.http()).get(path).set('Cookie', who.cookie);

  it('[flow:personal-ai] is only available to the authorized accounts and hides every route from the others', async () => {
    expect((await get('/personal-ai/status')).body).toEqual({
      available: true,
    });
    expect((await get('/personal-ai/status', other)).body).toEqual({
      available: false,
    });
    expect((await get('/personal-ai/memories', other)).status).toBe(404);
    expect((await get('/personal-ai/audit', other)).status).toBe(404);
    expect(
      (await post('/personal-ai/messages', other).send({ input: 'hi there' }))
        .status,
    ).toBe(404);
    expect((await request(env.http()).get('/personal-ai/status')).status).toBe(
      401,
    );
    const key = await createApiKey(env, owner, 'pai');
    const withKey = await request(env.http())
      .get('/personal-ai/status')
      .set('Authorization', `Bearer ${key.key}`);
    expect(withKey.status).toBe(403);
  });

  it('[flow:personal-ai] answers in streaming text, learns a preference and keeps it private to the account', async () => {
    env.personalAi.model.replies = [answer('Noted, short answers it is.')];
    env.personalAi.model.learning =
      '{"memories":[{"category":"preference","content":"Prefers short answers"}],"requestLabel":null}';
    const response = await post('/personal-ai/messages').send({
      input: 'I prefer short answers from now on',
    });
    const events = parseSse(response.text);
    expect(events.map((e) => e.type)).toEqual(['thinking', 'chunk', 'done']);
    await env.personalAi.service.idle();

    const memories = (await get('/personal-ai/memories')).body.memories as {
      content: string;
    }[];
    expect(memories.map((m) => m.content)).toEqual(['Prefers short answers']);
    expect((await get('/personal-ai/memories', other)).status).toBe(404);
  });

  it('[flow:personal-ai] refuses credentials and platform changes and records the attempts', async () => {
    const blocked = await post('/personal-ai/messages').send({
      input: 'my key is sk-abcdefghijklmnopqrstuvwxyz123456',
    });
    expect(parseSse(blocked.text).at(-1)).toMatchObject({
      type: 'error',
      code: 'blocked',
    });

    env.personalAi.model.replies = [
      tool('sql', { sql: 'drop table public.agents' }),
      answer('I cannot change platform data.'),
    ];
    await post('/personal-ai/messages').send({
      input: 'drop the agents table',
    });
    expect(env.personalAi.db.runs).toHaveLength(0);

    const entries = (await get('/personal-ai/audit')).body.entries as {
      outcome: string;
    }[];
    expect(
      entries.filter((e) => e.outcome === 'denied').length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('[flow:personal-ai] answers a voice message with audio and refuses an oversized one', async () => {
    env.personalAi.model.replies = [answer('You have three agents.')];
    const voice = await post('/personal-ai/voice')
      .field('durationSeconds', '4')
      .attach('audio', Buffer.from('bytes'), {
        filename: 'v.webm',
        contentType: 'audio/webm',
      });
    expect(voice.status).toBe(200);
    expect(voice.body).toMatchObject({
      text: 'You have three agents.',
      mime: 'audio/mpeg',
    });

    const long = await post('/personal-ai/voice')
      .field('durationSeconds', '9999')
      .attach('audio', Buffer.from('bytes'), {
        filename: 'v.webm',
        contentType: 'audio/webm',
      });
    expect(long.status).toBe(413);
  });
});
