import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createEvalApp,
  MINUTES,
  PASSWORD,
  signUpAndLogin,
  WEB_ORIGIN,
  type EvalApp,
} from './harness.js';

const HOUR = 60 * MINUTES;

describe('authentication', () => {
  let env: EvalApp;

  beforeEach(async () => {
    env = await createEvalApp();
  });
  afterEach(() => env.close());

  it('creates an account that can then be used, and never exposes secrets (CA1)', async () => {
    const { cookie } = await signUpAndLogin(env, 'Ana@Example.com');
    const me = await request(env.http())
      .get('/auth/me')
      .set('Cookie', cookie)
      .expect(200);
    expect(me.body).toEqual({
      id: expect.any(String),
      email: 'ana@example.com',
    });
    expect(JSON.stringify(me.body)).not.toMatch(/password|hash|token/i);
  });

  it('rejects weak or malformed credentials at sign-up (CA2)', async () => {
    for (const body of [
      { email: 'bad', password: PASSWORD },
      { email: 'a@b.co', password: 'short' },
      { email: 'a@b.co', password: 'x'.repeat(129) },
      { email: 'a@b.co', password: PASSWORD, isAdmin: true },
    ]) {
      await request(env.http()).post('/auth/signup').send(body).expect(400);
    }
  });

  it('answers a repeated email with 409 without revealing more (CA2)', async () => {
    await signUpAndLogin(env, 'dup@example.com');
    const repeated = await request(env.http())
      .post('/auth/signup')
      .send({ email: 'DUP@example.com', password: PASSWORD })
      .expect(409);
    expect(JSON.stringify(repeated.body)).not.toContain('dup@example.com');
  });

  it('gives the same 401 for a wrong password and an unknown email (CA3)', async () => {
    await signUpAndLogin(env, 'known@example.com');
    const wrong = await request(env.http())
      .post('/auth/login')
      .send({ email: 'known@example.com', password: 'not-the-password-1' })
      .expect(401);
    const unknown = await request(env.http())
      .post('/auth/login')
      .send({ email: 'ghost@example.com', password: 'not-the-password-1' })
      .expect(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  it('locks logins after 5 failures even for the right password, then unlocks (CA4)', async () => {
    await signUpAndLogin(env, 'lock@example.com');
    for (let i = 0; i < 5; i += 1) {
      await request(env.http())
        .post('/auth/login')
        .send({ email: 'lock@example.com', password: 'not-the-password-1' })
        .expect(401);
    }
    await request(env.http())
      .post('/auth/login')
      .send({ email: 'lock@example.com', password: PASSWORD })
      .expect(429);
    env.advance(16 * MINUTES);
    await request(env.http())
      .post('/auth/login')
      .send({ email: 'lock@example.com', password: PASSWORD })
      .expect(200);
  });

  it('locks unknown emails too, so lockout does not reveal which accounts exist (CA4)', async () => {
    for (let i = 0; i < 5; i += 1) {
      await request(env.http())
        .post('/auth/login')
        .send({ email: 'ghost@example.com', password: 'not-the-password-1' })
        .expect(401);
    }
    await request(env.http())
      .post('/auth/login')
      .send({ email: 'ghost@example.com', password: 'not-the-password-1' })
      .expect(429);
  });

  it('limits sign-ups from one origin to 10 per hour (CA4)', async () => {
    for (let i = 0; i < 10; i += 1) {
      await request(env.http())
        .post('/auth/signup')
        .send({ email: `user${i}@example.com`, password: PASSWORD })
        .expect(201);
    }
    await request(env.http())
      .post('/auth/signup')
      .send({ email: 'user10@example.com', password: PASSWORD })
      .expect(429);
    env.advance(HOUR + MINUTES);
    await request(env.http())
      .post('/auth/signup')
      .send({ email: 'user10@example.com', password: PASSWORD })
      .expect(201);
  });

  it('ends the session on logout and after 8 hours (CA5)', async () => {
    const first = await signUpAndLogin(env, 'one@example.com');
    await request(env.http())
      .post('/auth/logout')
      .set('Cookie', first.cookie)
      .expect(204);
    await request(env.http())
      .get('/auth/me')
      .set('Cookie', first.cookie)
      .expect(401);

    const second = await signUpAndLogin(env, 'two@example.com');
    env.advance(8 * HOUR - MINUTES);
    await request(env.http())
      .get('/auth/me')
      .set('Cookie', second.cookie)
      .expect(200);
    env.advance(2 * MINUTES);
    await request(env.http())
      .get('/auth/me')
      .set('Cookie', second.cookie)
      .expect(401);
  });

  it('keeps the session in an HttpOnly cookie and never in the response body', async () => {
    await request(env.http())
      .post('/auth/signup')
      .send({ email: 'cookie@example.com', password: PASSWORD });
    const login = await request(env.http())
      .post('/auth/login')
      .send({ email: 'cookie@example.com', password: PASSWORD })
      .expect(200);
    const setCookie = String(login.headers['set-cookie']);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toMatch(/SameSite=(Lax|Strict)/);
    const token = setCookie.split(';')[0]?.split('=')[1] ?? '';
    expect(JSON.stringify(login.body)).not.toContain(token);
  });

  it('refuses state-changing requests from another origin even with a valid session', async () => {
    const { cookie } = await signUpAndLogin(env, 'csrf@example.com');
    const attack = await request(env.http())
      .post('/agents')
      .set('Cookie', cookie)
      .set('Origin', 'http://evil.example')
      .send({ name: 'Forged', instructions: 'x' })
      .expect(403);
    expect(attack.body).not.toHaveProperty('id');
    expect(env.agents.agents.size).toBe(0);
    await request(env.http())
      .post('/agents')
      .set('Cookie', cookie)
      .set('Origin', WEB_ORIGIN)
      .send({ name: 'Legit', instructions: 'x' })
      .expect(201);
  });
});
