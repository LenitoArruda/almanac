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
import { ApiKeysService } from './api-keys.service.js';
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

@Controller('probe')
class ProbeController {
  @Get()
  read(@CurrentAccount() account: AccountPrincipal) {
    return { id: account.id };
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

describe('auth over HTTP (spec 016)', () => {
  let app: INestApplication<App>;
  let now: number;
  let warnings: string[];

  const cookieOf = (response: request.Response): string => {
    const header = response.headers['set-cookie'];
    const raw = Array.isArray(header) ? header[0] : header;
    return (raw ?? '').split(';')[0] ?? '';
  };

  async function signUpAndLogin(email = 'a@b.co'): Promise<string> {
    await request(app.getHttpServer())
      .post('/auth/signup')
      .send({ email, password: PASSWORD })
      .expect(201);
    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    return cookieOf(login);
  }

  beforeEach(async () => {
    now = Date.parse('2026-01-01T00:00:00.000Z');
    warnings = [];
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(
      (message: unknown) => {
        warnings.push(String(message));
      },
    );
    const store = new InMemoryAccountsStore(() => now);
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController, ProbeController],
      providers: [
        { provide: AUTH_CONFIG, useValue: readAuthConfig({ WEB_ORIGIN: WEB }) },
        { provide: ACCOUNTS_STORE, useValue: store },
        { provide: API_KEYS_STORE, useValue: new InMemoryApiKeysStore(store) },
        ApiKeysService,
        { provide: AUTH_CLOCK, useValue: () => now },
        SecurityLog,
        AuthService,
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

  it('creates an account and returns it without the password (CA1)', async () => {
    const response = await request(app.getHttpServer())
      .post('/auth/signup')
      .send({ email: 'a@b.co', password: PASSWORD })
      .expect(201);
    expect(response.body).toEqual({ id: expect.any(String), email: 'a@b.co' });
    expect(JSON.stringify(response.body)).not.toContain(PASSWORD);
  });

  it('answers 400 for an invalid sign-up and 409 for a repeated email (CA2)', async () => {
    await request(app.getHttpServer())
      .post('/auth/signup')
      .send({ email: 'bad', password: 'short' })
      .expect(400);
    await signUpAndLogin();
    await request(app.getHttpServer())
      .post('/auth/signup')
      .send({ email: 'A@B.co', password: PASSWORD })
      .expect(409);
  });

  it('sets an HttpOnly, SameSite=Lax session cookie on login (decision 5)', async () => {
    await request(app.getHttpServer())
      .post('/auth/signup')
      .send({ email: 'a@b.co', password: PASSWORD });
    const response = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'a@b.co', password: PASSWORD })
      .expect(200);
    const header = String(response.headers['set-cookie']);
    expect(header).toContain('almanac_session=');
    expect(header).toContain('HttpOnly');
    expect(header).toContain('SameSite=Lax');
    expect(header).toContain('Path=/');
    expect(response.body).toEqual({ id: expect.any(String), email: 'a@b.co' });
    expect(JSON.stringify(response.body)).not.toContain('almanac_session');
  });

  it('answers the same 401 for a wrong password and an unknown email (CA3)', async () => {
    await signUpAndLogin();
    const wrong = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'a@b.co', password: 'wrong-password-123' })
      .expect(401);
    const unknown = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'nobody@b.co', password: 'wrong-password-123' })
      .expect(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(wrong.headers['set-cookie']).toBeUndefined();
  });

  it('answers 429 after 5 failed logins, even with the right password (CA4)', async () => {
    await signUpAndLogin();
    for (let i = 0; i < 5; i += 1) {
      await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'a@b.co', password: 'wrong-password-123' })
        .expect(401);
    }
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'a@b.co', password: PASSWORD })
      .expect(429);
  });

  it('rejects a private route without credential or with a bad cookie (CA6)', async () => {
    await request(app.getHttpServer()).get('/probe').expect(401);
    await request(app.getHttpServer())
      .get('/probe')
      .set('Cookie', 'almanac_session=forged')
      .expect(401);
    await request(app.getHttpServer()).get('/auth/me').expect(401);
    await request(app.getHttpServer()).post('/auth/logout').expect(401);
  });

  it('lets a public route through and a valid session reach a private one (CA6)', async () => {
    await request(app.getHttpServer()).get('/probe/open').expect(200);
    const cookie = await signUpAndLogin();
    await request(app.getHttpServer())
      .get('/probe')
      .set('Cookie', cookie)
      .expect(200);
    const me = await request(app.getHttpServer())
      .get('/auth/me')
      .set('Cookie', cookie)
      .expect(200);
    expect(me.body.email).toBe('a@b.co');
  });

  it('ends the session on logout and expires it after 8 hours (CA5)', async () => {
    const cookie = await signUpAndLogin();
    await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Cookie', cookie)
      .expect(204);
    await request(app.getHttpServer())
      .get('/probe')
      .set('Cookie', cookie)
      .expect(401);

    const second = await signUpAndLogin('c@d.co');
    await request(app.getHttpServer())
      .get('/probe')
      .set('Cookie', second)
      .expect(200);
    now += 8 * 3_600_000 + 1;
    await request(app.getHttpServer())
      .get('/probe')
      .set('Cookie', second)
      .expect(401);
  });

  it('rejects state-changing browser requests from another origin (CSRF defense)', async () => {
    const cookie = await signUpAndLogin();
    await request(app.getHttpServer())
      .post('/probe')
      .set('Cookie', cookie)
      .set('Origin', 'http://evil.example')
      .expect(403);
    await request(app.getHttpServer())
      .post('/probe')
      .set('Cookie', cookie)
      .set('Origin', WEB)
      .expect(201);
    // Reads and requests with no Origin (server to server) are not affected.
    await request(app.getHttpServer())
      .get('/probe')
      .set('Cookie', cookie)
      .set('Origin', 'http://evil.example')
      .expect(200);
  });

  it('logs security events without passwords, tokens or emails (CA13)', async () => {
    const cookie = await signUpAndLogin();
    await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'a@b.co', password: 'wrong-password-123' });
    await request(app.getHttpServer()).get('/probe').expect(401);
    await request(app.getHttpServer())
      .get('/probe')
      .set('Cookie', 'almanac_session=forged');
    await request(app.getHttpServer())
      .post('/probe')
      .set('Cookie', cookie)
      .set('Origin', 'http://evil.example');

    const log = warnings.join('\n');
    expect(log).toContain('login_failed');
    expect(log).toContain('access_denied');
    expect(log).toContain('no_credential');
    expect(log).toContain('invalid_session');
    expect(log).toContain('origin_rejected');
    expect(log).toContain('"route":"/probe"');
    for (const secret of [
      PASSWORD,
      'wrong-password-123',
      'a@b.co',
      cookie.split('=')[1] as string,
      'forged',
    ]) {
      expect(log).not.toContain(secret);
    }
  });
});
