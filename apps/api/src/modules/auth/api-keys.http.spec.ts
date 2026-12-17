import {
  Controller,
  Get,
  Logger,
  Post,
  type INestApplication,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InMemoryAccountsStore } from './accounts.store.fake.js';
import { ApiKeysController } from './api-keys.controller.js';
import { ApiKeysService, hashApiKey } from './api-keys.service.js';
import { InMemoryApiKeysStore } from './api-keys.store.fake.js';
import { API_KEYS_STORE } from './api-keys.types.js';
import { AUTH_CONFIG, readAuthConfig } from './auth.config.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AUTH_CLOCK, AuthService } from './auth.service.js';
import { ACCOUNTS_STORE, type AccountPrincipal } from './auth.types.js';
import { CurrentAccount, Public } from './decorators.js';
import { SecurityLog } from './security-log.js';

const WEB = 'http://localhost:5173';
const PASSWORD = 'a-long-enough-password';
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

@Controller('probe')
class ProbeController {
  @Get()
  read(@CurrentAccount() account: AccountPrincipal) {
    return { id: account.id, via: account.authMethod };
  }

  @Post()
  write() {
    return { ok: true };
  }

  @Public()
  @Get('open')
  open() {
    return { open: true };
  }
}

describe('API keys over HTTP (spec 025)', () => {
  let app: INestApplication<App>;
  let now: number;
  let store: InMemoryApiKeysStore;
  let warnings: string[];

  const http = () => app.getHttpServer();
  const cookieOf = (response: request.Response): string => {
    const header = response.headers['set-cookie'];
    const raw = Array.isArray(header) ? header[0] : header;
    return (raw ?? '').split(';')[0] ?? '';
  };

  async function signUpAndLogin(email: string): Promise<string> {
    await request(http())
      .post('/auth/signup')
      .send({ email, password: PASSWORD })
      .expect(201);
    const login = await request(http())
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return cookieOf(login);
  }

  type Created = { id: string; key: string; hint: string; name: string };
  async function createKey(
    cookie: string,
    body: object = { name: 'ci' },
  ): Promise<Created> {
    const response = await request(http())
      .post('/api-keys')
      .set('Cookie', cookie)
      .send(body)
      .expect(201);
    return response.body as Created;
  }

  const bearer = (key: string) => `Bearer ${key}`;

  beforeEach(async () => {
    now = Date.parse('2026-01-01T00:00:00.000Z');
    warnings = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(
      (message: unknown) => {
        warnings.push(String(message));
      },
    );
    const accounts = new InMemoryAccountsStore(() => now);
    store = new InMemoryApiKeysStore(accounts);
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController, ApiKeysController, ProbeController],
      providers: [
        {
          provide: AUTH_CONFIG,
          useValue: readAuthConfig({
            WEB_ORIGIN: WEB,
            AUTH_API_KEYS_MAX_ACTIVE: '3',
          }),
        },
        { provide: ACCOUNTS_STORE, useValue: accounts },
        { provide: API_KEYS_STORE, useValue: store },
        { provide: AUTH_CLOCK, useValue: () => now },
        SecurityLog,
        AuthService,
        ApiKeysService,
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  describe('create and list', () => {
    it('shows the full key once and lists only a hint (CA1, CA3)', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      const created = await createKey(cookie);
      expect(created.key).toMatch(/^alm_[A-Za-z0-9_-]{43}$/);

      const listed = await request(http())
        .get('/api-keys')
        .set('Cookie', cookie)
        .expect(200);
      const body = listed.body as Created[];
      expect(body).toHaveLength(1);
      expect(body[0]).toMatchObject({
        id: created.id,
        name: 'ci',
        status: 'active',
        lastUsedAt: null,
        expiresAt: null,
      });
      expect(body[0]?.hint).toBe(`alm_...${created.key.slice(-4)}`);
      expect(JSON.stringify(listed.body)).not.toContain(created.key);
    });

    it('stores only a hash of the key and never repeats a key (CA2, CA3)', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      const first = await createKey(cookie, { name: 'one' });
      const second = await createKey(cookie, { name: 'two' });
      expect(first.key).not.toBe(second.key);
      const stored = JSON.stringify([...store.rows.values()]);
      expect(stored).not.toContain(first.key);
      expect(stored).toContain(hashApiKey(first.key));
    });

    it('validates the payload and creates nothing (CA4)', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      const bad: object[] = [
        {},
        { name: '' },
        { name: '   ' },
        { name: 'x'.repeat(81) },
        { name: 'ok', unknown: 1 },
        { name: 'ok', expiresAt: 'tomorrow' },
        { name: 'ok', expiresAt: new Date(now - DAY).toISOString() },
      ];
      for (const body of bad) {
        await request(http())
          .post('/api-keys')
          .set('Cookie', cookie)
          .send(body)
          .expect(400);
      }
      expect(store.rows.size).toBe(0);
    });

    it('refuses a repeated active name, frees it after revoking, and enforces the limit (CA4)', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      const first = await createKey(cookie, { name: 'Deploy' });
      await request(http())
        .post('/api-keys')
        .set('Cookie', cookie)
        .send({ name: ' deploy ' })
        .expect(409);
      await request(http())
        .delete(`/api-keys/${first.id}`)
        .set('Cookie', cookie)
        .expect(204);
      await createKey(cookie, { name: 'Deploy' });
      await createKey(cookie, { name: 'b' });
      await createKey(cookie, { name: 'c' });
      const limit = await request(http())
        .post('/api-keys')
        .set('Cookie', cookie)
        .send({ name: 'd' })
        .expect(400);
      expect(JSON.stringify(limit.body)).toMatch(/at most 3/);
    });

    it('requires a session to manage keys (401) (CA23)', async () => {
      await request(http()).get('/api-keys').expect(401);
      await request(http()).post('/api-keys').send({ name: 'x' }).expect(401);
    });

    it('isolates the keys of each account (CA5)', async () => {
      const a = await signUpAndLogin('a@b.co');
      const b = await signUpAndLogin('b@b.co');
      const keyB = await createKey(b, { name: 'b-key' });
      const listedByA = await request(http())
        .get('/api-keys')
        .set('Cookie', a)
        .expect(200);
      expect(listedByA.body).toEqual([]);
      await request(http())
        .delete(`/api-keys/${keyB.id}`)
        .set('Cookie', a)
        .expect(404);
      await request(http())
        .get('/probe')
        .set('Authorization', bearer(keyB.key))
        .expect(200);
    });

    it('answers 404 for an id that is not a uuid or does not exist', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      await request(http())
        .delete('/api-keys/not-a-uuid')
        .set('Cookie', cookie)
        .expect(404);
      await request(http())
        .delete('/api-keys/00000000-0000-4000-8000-000000000000')
        .set('Cookie', cookie)
        .expect(404);
    });
  });

  describe('Bearer authentication', () => {
    it('authenticates as the account of the key, without a cookie (CA9)', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      const me = await request(http()).get('/auth/me').set('Cookie', cookie);
      const { key } = await createKey(cookie);
      const response = await request(http())
        .get('/probe')
        .set('Authorization', bearer(key))
        .expect(200);
      expect(response.body).toEqual({
        id: (me.body as { id: string }).id,
        via: 'api_key',
      });
      const viaCookie = await request(http())
        .get('/probe')
        .set('Cookie', cookie)
        .expect(200);
      expect((viaCookie.body as { via: string }).via).toBe('session');
    });

    it('does not let a key manage keys: 403, and no key is created (CA10)', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      const { key, id } = await createKey(cookie);
      const auth = { Authorization: bearer(key) };
      await request(http())
        .post('/api-keys')
        .set(auth)
        .send({ name: 'n' })
        .expect(403);
      await request(http()).get('/api-keys').set(auth).expect(403);
      await request(http()).delete(`/api-keys/${id}`).set(auth).expect(403);
      expect(store.rows.size).toBe(1);
      expect(
        warnings.filter((line) => line.includes('api_key_manage_denied')),
      ).toHaveLength(3);
    });

    it('never falls back to the cookie when a Bearer is sent (CA11)', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      for (const header of [
        'Bearer',
        'Bearer alm_nope',
        'Basic dXNlcjpwYXNz',
        bearer('alm_' + 'A'.repeat(43)),
      ]) {
        const response = await request(http())
          .get('/probe')
          .set('Cookie', cookie)
          .set('Authorization', header)
          .expect(401);
        expect(response.headers['www-authenticate']).toBe('Bearer');
      }
    });

    it('answers the same 401 for unknown, revoked and expired keys (CA6, CA8, CA12)', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      const revoked = await createKey(cookie, { name: 'revoked' });
      const expiring = await createKey(cookie, {
        name: 'expiring',
        expiresAt: new Date(now + DAY).toISOString(),
      });
      const forever = await createKey(cookie, { name: 'forever' });
      await request(http())
        .get('/probe')
        .set('Authorization', bearer(expiring.key))
        .expect(200);
      await request(http())
        .delete(`/api-keys/${revoked.id}`)
        .set('Cookie', cookie)
        .expect(204);
      now += DAY + MINUTE;

      const responses = [];
      for (const key of ['alm_' + 'B'.repeat(43), revoked.key, expiring.key]) {
        responses.push(
          await request(http())
            .get('/probe')
            .set('Authorization', bearer(key))
            .expect(401),
        );
      }
      const bodies = new Set(responses.map((r) => JSON.stringify(r.body)));
      expect(bodies.size).toBe(1);
      for (const response of responses) {
        expect(response.headers['www-authenticate']).toBe('Bearer');
      }
      await request(http())
        .get('/probe')
        .set('Authorization', bearer(forever.key))
        .expect(200);

      // The session of 8 hours ended while the clock moved a day: sign in again.
      const login = await request(http())
        .post('/auth/login')
        .send({ email: 'a@b.co', password: PASSWORD })
        .expect(200);
      const listed = (
        await request(http()).get('/api-keys').set('Cookie', cookieOf(login))
      ).body as { name: string; status: string }[];
      expect(Object.fromEntries(listed.map((k) => [k.name, k.status]))).toEqual(
        {
          revoked: 'revoked',
          expiring: 'expired',
          forever: 'active',
        },
      );
    });

    it('revokes idempotently, keeping the first revocation date (CA7)', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      const { id } = await createKey(cookie);
      await request(http())
        .delete(`/api-keys/${id}`)
        .set('Cookie', cookie)
        .expect(204);
      const first = store.rows.get(id)?.revokedAt;
      now += 60 * MINUTE;
      await request(http())
        .delete(`/api-keys/${id}`)
        .set('Cookie', cookie)
        .expect(204);
      expect(store.rows.get(id)?.revokedAt).toEqual(first);
    });

    it('limits invalid attempts per origin and then answers 429 (CA13)', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      const { key } = await createKey(cookie);
      for (let i = 0; i < 20; i++) {
        await request(http())
          .get('/probe')
          .set('Authorization', bearer('alm_' + 'C'.repeat(43)))
          .expect(401);
      }
      await request(http())
        .get('/probe')
        .set('Authorization', bearer('alm_' + 'C'.repeat(43)))
        .expect(429);
      // The window passes: the origin may try again.
      now += MINUTE + 1;
      await request(http())
        .get('/probe')
        .set('Authorization', bearer(key))
        .expect(200);
      expect(
        warnings.filter((line) => line.includes('api_key_rate_limited')),
      ).toHaveLength(1);
    });

    it('does not count valid calls against the limit', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      const { key } = await createKey(cookie);
      for (let i = 0; i < 30; i++) {
        await request(http())
          .get('/probe')
          .set('Authorization', bearer(key))
          .expect(200);
      }
    });

    it('has no browser origin to verify for a Bearer request, but keeps it for cookies (CA14)', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      const { key } = await createKey(cookie);
      await request(http())
        .post('/probe')
        .set('Origin', 'http://evil.example')
        .set('Authorization', bearer(key))
        .expect(201);
      await request(http())
        .post('/probe')
        .set('Origin', 'http://evil.example')
        .set('Cookie', cookie)
        .expect(403);
    });

    it('ignores Authorization on public routes (CA14b)', async () => {
      await request(http())
        .get('/probe/open')
        .set('Authorization', 'Bearer alm_nope')
        .expect(200);
      await request(http())
        .post('/auth/signup')
        .set('Authorization', 'Bearer alm_nope')
        .send({ email: 'x@y.co', password: PASSWORD })
        .expect(201);
    });

    it('records last use with 1 minute precision (CA15)', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      const { key, id } = await createKey(cookie);
      const use = () =>
        request(http()).get('/probe').set('Authorization', bearer(key));
      await use().expect(200);
      expect(store.rows.get(id)?.lastUsedAt?.getTime()).toBe(now);
      const first = now;
      now += 30_000;
      await use().expect(200);
      expect(store.rows.get(id)?.lastUsedAt?.getTime()).toBe(first);
      now += 31_000;
      await use().expect(200);
      expect(store.rows.get(id)?.lastUsedAt?.getTime()).toBe(now);
    });
  });

  describe('logs (CA21, CA22)', () => {
    it('logs denials with reason, route and hint, never the key', async () => {
      const cookie = await signUpAndLogin('a@b.co');
      const revoked = await createKey(cookie, { name: 'old' });
      await request(http())
        .delete(`/api-keys/${revoked.id}`)
        .set('Cookie', cookie)
        .expect(204);
      const unknown = 'alm_' + 'D'.repeat(43);
      await request(http())
        .get('/probe')
        .set('Authorization', bearer(revoked.key))
        .expect(401);
      await request(http())
        .get('/probe')
        .set('Authorization', bearer(unknown))
        .expect(401);

      const events = warnings.filter((line) => line.includes('api_key_denied'));
      expect(events).toHaveLength(2);
      expect(events[0]).toContain('revoked_key');
      expect(events[0]).toContain(revoked.hint);
      expect(events[1]).toContain('unknown_key');
      expect(events[1]).toContain('/probe');
      const everything = warnings.join('\n');
      expect(everything).not.toContain(revoked.key);
      expect(everything).not.toContain(unknown);
    });
  });
});
