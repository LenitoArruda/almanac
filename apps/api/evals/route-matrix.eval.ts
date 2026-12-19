import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createApiKey,
  createEvalApp,
  signUpAndLogin,
  WEB_ORIGIN,
  type EvalApp,
  type RouteEntry,
} from './harness.js';

// Spec 016, CA6: every route is private except these three (the MCP, public in
// spec 024, requires an API key since spec 025, CA23). A new route that
// is public by mistake (or a new public route nobody approved) fails here.
const ALLOWED_PUBLIC = [
  'POST /auth/signup',
  'POST /auth/login',
  'POST /webhooks/agents/:token',
];

const SAMPLE_ID = '00000000-0000-4000-8000-000000000000';
const key = (route: RouteEntry) => `${route.method} ${route.path}`;
const concretePath = (route: RouteEntry) =>
  route.path.replace(/:[A-Za-z]+/g, SAMPLE_ID);

const MCP = (route: RouteEntry) => route.path === '/mcp';
// Routes only a browser session may call: they answer 403 to an API key (spec 025; the chat, spec 040).
const MANAGES_KEYS = (route: RouteEntry) =>
  route.path.startsWith('/api-keys') ||
  route.path === '/chat' ||
  route.path.startsWith('/personal-ai');

function send(
  env: EvalApp,
  route: RouteEntry,
  credential?: { cookie?: string; bearer?: string },
) {
  const method = route.method.toLowerCase() as
    'get' | 'post' | 'patch' | 'delete';
  let call = request(env.http())[method](concretePath(route));
  if (credential?.cookie) call = call.set('Cookie', credential.cookie);
  if (credential?.bearer) {
    call = call.set('Authorization', `Bearer ${credential.bearer}`);
  }
  return call;
}

describe('route matrix', () => {
  let env: EvalApp;
  let cookie: string;
  let apiKey: string;

  beforeAll(async () => {
    // The matrix sends many invalid keys on purpose: lift the per-origin limit (CA13 has its own test).
    env = await createEvalApp({
      authEnv: { AUTH_API_KEY_FAILURES_PER_MINUTE: '1000000' },
    });
    ({ cookie } = await signUpAndLogin(env, 'matrix@example.com'));
    // Created now: a later test ends the session of this account (logout).
    apiKey = (await createApiKey(env, { cookie }, 'matrix key')).key;
  });
  afterAll(() => env.close());

  it('finds the routes of the real controllers', () => {
    // Guards against an empty matrix passing for the wrong reason.
    expect(env.routes.length).toBeGreaterThan(15);
    expect(env.routes.map(key)).toEqual(
      expect.arrayContaining([
        'GET /agents',
        'POST /agents/:id/run',
        'POST /rag/texts',
        'GET /cache/stats',
        'GET /tools',
        'GET /',
      ]),
    );
  });

  it('exposes exactly the approved public routes', () => {
    const open = env.routes
      .filter((route) => route.isPublic)
      .map(key)
      .sort();
    expect(open).toEqual([...ALLOWED_PUBLIC].sort());
  });

  it('answers 401 to every private route without a credential', async () => {
    const failures: string[] = [];
    for (const route of env.routes.filter((r) => !r.isPublic)) {
      const { status } = await send(env, route);
      if (status !== 401) failures.push(`${key(route)} -> ${status}`);
    }
    expect(failures).toEqual([]);
  });

  it('answers 401 to every private route with a forged or ended session', async () => {
    const failures: string[] = [];
    for (const route of env.routes.filter((r) => !r.isPublic)) {
      const { status } = await send(env, route, {
        cookie: 'almanac_session=forged-token',
      });
      if (status !== 401) failures.push(`${key(route)} -> ${status}`);
    }
    expect(failures).toEqual([]);
  });

  it('lets a valid session through every private route (no over-blocking)', async () => {
    const failures: string[] = [];
    // Logout ends the session, so it must be the last route to use it.
    const ends = (route: RouteEntry) => key(route) === 'POST /auth/logout';
    const ordered = env.routes
      .filter((r) => !r.isPublic)
      .sort((x, y) => Number(ends(x)) - Number(ends(y)));
    for (const route of ordered) {
      // The MCP only answers to an API key (spec 025): a session gets 401 there.
      if (MCP(route)) continue;
      const { status } = await send(env, route, { cookie });
      if (status === 401 || status === 403 || status >= 500) {
        failures.push(`${key(route)} -> ${status}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('answers 401 to every private route with an invalid Bearer, even with a valid session (CA11, CA23)', async () => {
    const fresh = await signUpAndLogin(env, 'fresh@example.com');
    const failures: string[] = [];
    const attempts = ['alm_not-a-real-key', '', 'Basic dXNlcjpwYXNz'];
    for (const route of env.routes.filter((r) => !r.isPublic)) {
      for (const value of attempts) {
        const call = send(env, route, { cookie: fresh.cookie });
        const withHeader = call.set(
          'Authorization',
          value.startsWith('Basic') ? value : `Bearer ${value}`,
        );
        const { status } = await withHeader;
        if (status !== 401)
          failures.push(`${key(route)} [${value}] -> ${status}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('lets a valid API key through every private route that is not session-only (CA9, CA23)', async () => {
    const failures: string[] = [];
    const ends = (route: RouteEntry) =>
      key(route) === 'POST /auth/logout' || MANAGES_KEYS(route);
    for (const route of env.routes
      .filter((r) => !r.isPublic && !MANAGES_KEYS(r))
      .sort((x, y) => Number(ends(x)) - Number(ends(y)))) {
      // Logout only ends a cookie session: with a key it is a harmless 204.
      const { status } = await send(env, route, { bearer: apiKey });
      if (status === 401 || status === 403 || status >= 500) {
        failures.push(`${key(route)} -> ${status}`);
      }
    }
    expect(failures).toEqual([]);
  });

  it('answers 403 to an API key on the routes that manage keys, and 401 to a session on the MCP (CA10, CA23)', async () => {
    for (const route of env.routes.filter(MANAGES_KEYS)) {
      const { status } = await send(env, route, { bearer: apiKey });
      expect(status, key(route)).toBe(403);
      const noCredential = await send(env, route);
      expect(noCredential.status, key(route)).toBe(401);
    }
    for (const route of env.routes.filter(MCP)) {
      const { status } = await send(env, route, { cookie });
      expect(status, key(route)).toBe(401);
    }
  });

  it('ignores Authorization on the public routes (CA14b)', async () => {
    const login = env.routes.find((r) => key(r) === 'POST /auth/login');
    const { status } = await send(env, login as RouteEntry, {
      bearer: 'alm_not-a-real-key',
    }).send({});
    expect(status).toBe(400);
  });

  it('keeps the public routes reachable without a session', async () => {
    const body = (route: RouteEntry) => send(env, route).send({});
    const signup = env.routes.find((r) => key(r) === 'POST /auth/signup');
    const login = env.routes.find((r) => key(r) === 'POST /auth/login');
    const webhook = env.routes.find(
      (r) => key(r) === 'POST /webhooks/agents/:token',
    );
    expect((await body(signup as RouteEntry)).status).toBe(400);
    expect((await body(login as RouteEntry)).status).toBe(400);
    // An unknown webhook token is "not found", never "unauthorized".
    expect((await body(webhook as RouteEntry)).status).toBe(404);
  });

  it('does not change how unknown routes and the CORS preflight behave', async () => {
    await request(env.http()).get('/no/such/route').expect(404);
    const preflight = await request(env.http())
      .options('/agents')
      .set('Origin', WEB_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);
    expect(preflight.headers['access-control-allow-origin']).toBe(WEB_ORIGIN);
    expect(preflight.headers['access-control-allow-credentials']).toBe('true');
  });
});
