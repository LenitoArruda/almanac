import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createEvalApp,
  signUpAndLogin,
  WEB_ORIGIN,
  type EvalApp,
  type RouteEntry,
} from './harness.js';

// Spec 016, CA6: every route is private except these three. A new route that
// is public by mistake (or a new public route nobody approved) fails here.
const ALLOWED_PUBLIC = [
  'POST /auth/signup',
  'POST /auth/login',
  'POST /webhooks/agents/:token',
  // MCP server (spec 024): no client authentication in this version, by user
  // decision. It is off unless MCP_ACCOUNT_EMAIL is set; GET and DELETE only answer 405.
  'POST /mcp',
  'GET /mcp',
  'DELETE /mcp',
];

const SAMPLE_ID = '00000000-0000-4000-8000-000000000000';
const key = (route: RouteEntry) => `${route.method} ${route.path}`;
const concretePath = (route: RouteEntry) =>
  route.path.replace(/:[A-Za-z]+/g, SAMPLE_ID);

function send(env: EvalApp, route: RouteEntry, cookie?: string) {
  const method = route.method.toLowerCase() as
    'get' | 'post' | 'patch' | 'delete';
  const call = request(env.http())[method](concretePath(route));
  return cookie ? call.set('Cookie', cookie) : call;
}

describe('route matrix', () => {
  let env: EvalApp;
  let cookie: string;

  beforeAll(async () => {
    env = await createEvalApp();
    ({ cookie } = await signUpAndLogin(env, 'matrix@example.com'));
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
      const { status } = await send(env, route, 'almanac_session=forged-token');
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
      const { status } = await send(env, route, cookie);
      if (status === 401 || status === 403 || status >= 500) {
        failures.push(`${key(route)} -> ${status}`);
      }
    }
    expect(failures).toEqual([]);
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
