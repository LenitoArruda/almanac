import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEvalApp, signUpAndLogin, type EvalApp } from './harness.js';

const RUN_ID = '22222222-2222-4222-8222-222222222222';
const UNKNOWN_ID = '33333333-3333-4333-8333-333333333333';

type Account = { cookie: string; id: string };

describe('account isolation', () => {
  let env: EvalApp;
  let a: Account;
  let b: Account;
  let agentId: string;

  const as = (account: Account) => ({
    get: (url: string) =>
      request(env.http()).get(url).set('Cookie', account.cookie),
    post: (url: string) =>
      request(env.http()).post(url).set('Cookie', account.cookie),
    patch: (url: string) =>
      request(env.http()).patch(url).set('Cookie', account.cookie),
    delete: (url: string) =>
      request(env.http()).delete(url).set('Cookie', account.cookie),
  });

  beforeEach(async () => {
    env = await createEvalApp();
    a = await signUpAndLogin(env, 'a@example.com');
    b = await signUpAndLogin(env, 'b@example.com');
    const created = await as(a)
      .post('/agents')
      .send({
        name: 'Agent of A',
        instructions: 'Help A',
        status: 'active',
        trigger: { webhook: { enabled: true } },
      })
      .expect(201);
    agentId = (created.body as { id: string }).id;
  });
  afterEach(() => env.close());

  describe('agents, runs and memory (CA8)', () => {
    it('creates agents owned by the creating account and lists only its own', async () => {
      expect(env.agents.agents.get(agentId)?.ownerId).toBe(a.id);
      const mine = await as(a).get('/agents').expect(200);
      const theirs = await as(b).get('/agents').expect(200);
      expect((mine.body as unknown[]).length).toBe(1);
      expect(theirs.body).toEqual([]);
    });

    it("answers 404, never 403, for every operation on another account's agent", async () => {
      const missing = await as(b).get(`/agents/${UNKNOWN_ID}`).expect(404);
      const attempts = [
        as(b).get(`/agents/${agentId}`),
        as(b).patch(`/agents/${agentId}`).send({ name: 'Hijacked' }),
        as(b).delete(`/agents/${agentId}`),
        as(b).post(`/agents/${agentId}/run`).send({ input: 'hi' }),
        as(b).get(`/agents/${agentId}/runs`),
        as(b).get(`/agents/${agentId}/memory`),
        as(b).post(`/agents/${agentId}/runs/${RUN_ID}/approve`),
        as(b).post(`/agents/${agentId}/runs/${RUN_ID}/reject`).send({}),
      ];
      for (const attempt of attempts) {
        const response = await attempt;
        expect(response.status).toBe(404);
        // Indistinguishable from an agent that does not exist at all.
        expect(response.body).toEqual(missing.body);
      }
      const intact = env.agents.agents.get(agentId);
      expect(intact?.name).toBe('Agent of A');
      expect(env.runtime.runs).toEqual([]);
      expect(env.runtime.decisions).toEqual([]);
    });

    it("does not let an agent trigger another account's agent (chain)", async () => {
      await as(b)
        .post('/agents')
        .send({
          name: 'Chain of B',
          instructions: 'x',
          trigger: { agent: { enabled: true, agentId } },
        })
        .expect(400);
    });

    it("runs belong to the agent's account when started by a webhook, with no session (CA7)", async () => {
      const agent = env.agents.agents.get(agentId);
      const token = agent?.trigger?.webhook?.token ?? '';
      await request(env.http())
        .post(`/webhooks/agents/${token}`)
        .send({ hello: 'world' })
        .expect(202);
      expect(env.runtime.invocations).toEqual([{ agentId, ownerId: a.id }]);
      await request(env.http())
        .post('/webhooks/agents/not-a-real-token')
        .send({})
        .expect(404);
    });
  });

  describe('plan approval (CA10)', () => {
    it('lets only the owner approve or reject, and records who decided', async () => {
      await as(b).post(`/agents/${agentId}/runs/${RUN_ID}/approve`).expect(404);
      await as(b)
        .post(`/agents/${agentId}/runs/${RUN_ID}/reject`)
        .send({})
        .expect(404);
      expect(env.runtime.decisions).toEqual([]);

      await as(a).post(`/agents/${agentId}/runs/${RUN_ID}/approve`).expect(200);
      await as(a)
        .post(`/agents/${agentId}/runs/${RUN_ID}/reject`)
        .send({})
        .expect(200);
      expect(env.runtime.decisions).toEqual([
        { kind: 'approve', agentId, decidedBy: a.id },
        { kind: 'reject', agentId, decidedBy: a.id },
      ]);
    });
  });

  describe('documents and RAG (CA9)', () => {
    let documentId: string;

    beforeEach(async () => {
      const created = await as(a)
        .post('/rag/texts')
        .send({ title: 'Secret of A', text: 'the launch code is 1234' })
        .expect(201);
      documentId = (created.body as { id: string }).id;
    });

    it("lists only the account's own documents", async () => {
      expect(
        ((await as(a).get('/rag/documents')).body as unknown[]).length,
      ).toBe(1);
      expect((await as(b).get('/rag/documents').expect(200)).body).toEqual([]);
    });

    it("treats deleting another account's document as a no-op", async () => {
      await as(b).delete(`/rag/documents/${documentId}`).expect(204);
      expect(
        ((await as(a).get('/rag/documents')).body as unknown[]).length,
      ).toBe(1);
    });

    it("never returns another account's chunks to a search or source listing", async () => {
      const scopeA = { account: a.id, namespace: '' };
      const scopeB = { account: b.id, namespace: b.id };
      expect(
        (await env.rag.search(scopeA, 'launch code')).length,
      ).toBeGreaterThan(0);
      expect(await env.rag.search(scopeB, 'launch code')).toEqual([]);
      expect(await env.rag.listSources(scopeB)).toEqual([]);
    });

    it("keeps each account's vectors in its own namespace", async () => {
      await as(b).post('/rag/texts').send({ text: 'B notes' }).expect(201);
      const namespaces = [...env.vectors.namespaces.entries()]
        .filter(([, records]) => records.size > 0)
        .map(([namespace]) => namespace)
        .sort();
      expect(namespaces).toEqual(['', b.id].sort());
    });
  });

  describe('cache (CA9)', () => {
    it("counts and clears only the account's own entries", async () => {
      const compute = () => Promise.resolve('answer');
      await env.cache.cache.getOrCompute('llm', a.id, { q: 1 }, compute);
      await env.cache.cache.getOrCompute('llm', a.id, { q: 2 }, compute);
      await env.cache.cache.getOrCompute('llm', b.id, { q: 1 }, compute);

      const statsA = (await as(a).get('/cache/stats').expect(200)).body as {
        layers: { redis: { entries: number } };
        scopes: { llm: { writes: number } };
      };
      const statsB = (await as(b).get('/cache/stats').expect(200))
        .body as typeof statsA;
      expect(statsA.layers.redis.entries).toBe(2);
      expect(statsA.scopes.llm.writes).toBe(2);
      expect(statsB.layers.redis.entries).toBe(1);
      expect(statsB.scopes.llm.writes).toBe(1);

      const cleared = await as(b).delete('/cache').expect(200);
      expect(JSON.stringify(cleared.body)).toContain('1');
      const after = (await as(a).get('/cache/stats').expect(200))
        .body as typeof statsA;
      expect(after.layers.redis.entries).toBe(2);
    });

    it("does not serve one account's cached answer to another (same input)", async () => {
      let calls = 0;
      const compute = () => {
        calls += 1;
        return Promise.resolve(`answer ${calls}`);
      };
      const first = await env.cache.cache.getOrCompute(
        'llm',
        a.id,
        { q: 'same' },
        compute,
      );
      const other = await env.cache.cache.getOrCompute(
        'llm',
        b.id,
        { q: 'same' },
        compute,
      );
      expect(first.value).toBe('answer 1');
      expect(other.value).toBe('answer 2');
      expect(other.source).toBe('origin');
    });
  });

  describe('data that existed before accounts (CA11)', () => {
    it('is adopted by the first account only', async () => {
      const fresh = await createEvalApp();
      try {
        fresh.agents.agents.set(UNKNOWN_ID, {
          id: UNKNOWN_ID,
          name: 'Legacy agent',
          description: null,
          instructions: 'old',
          trigger: null,
          model: 'openai/gpt-4o-mini',
          temperature: 1,
          status: 'active',
          tools: [],
          executionMode: 'single_shot',
          maxIterations: 5,
          requiresApproval: false,
          ownerId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        const first = await signUpAndLogin(fresh, 'first@example.com');
        const second = await signUpAndLogin(fresh, 'second@example.com');
        const firstList = await request(fresh.http())
          .get('/agents')
          .set('Cookie', first.cookie)
          .expect(200);
        const secondList = await request(fresh.http())
          .get('/agents')
          .set('Cookie', second.cookie)
          .expect(200);
        expect(
          (firstList.body as { name: string }[]).map((x) => x.name),
        ).toEqual(['Legacy agent']);
        expect(secondList.body).toEqual([]);
      } finally {
        await fresh.close();
      }
    });
  });
});
