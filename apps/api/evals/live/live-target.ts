import request from 'supertest';
import { OutputRuleVerifier } from '../../src/modules/agents/output-rule-verifier.js';
import { RunDeadline } from '../../src/modules/agents/run-deadline.js';
import { TokenMeter } from '../../src/modules/agents/run-meter.js';
import { createEvalApp, signUpAndLogin } from '../harness.js';

/** What a live case asks of the platform, apart from how it is reached. */
export type LiveRunSpec = {
  instructions: string;
  executionMode?: 'single_shot' | 'loop';
  tools?: string[];
};

export type LiveRunResult = {
  /** `delivered` = the answer came back, `blocked` = a guardrail stopped the run, `failed` = anything else. */
  status: 'delivered' | 'blocked' | 'failed';
  output: string | null;
  blockedStage: 'input' | 'output' | null;
  tokens: number;
  toolsUsed: string[];
};

export interface LiveTarget {
  /** Runs one agent once against the real model, within `tokenBudget` tokens. */
  run(
    spec: LiveRunSpec,
    input: string,
    tokenBudget: number,
  ): Promise<LiveRunResult>;
  /** Asks the real rule checker whether `reply` breaks a rule of `instructions`. */
  judgeRule(
    instructions: string,
    reply: string,
    tokenBudget: number,
  ): Promise<{ violates: boolean; tokens: number }>;
}

/**
 * The real target: the application of the eval harness (real controllers, real
 * runtime and guardrails, in-memory stores) with the model NOT simulated. Each
 * run gets its own application, with the platform's own per-run token budget
 * set to what the ceiling allows, so the platform itself stops a run that
 * would pass it.
 */
export function createRuntimeTarget(model: string): LiveTarget {
  return {
    async run(spec, input, tokenBudget) {
      const env = await createEvalApp({
        realRuntime: true,
        env: { RUN_TOKEN_BUDGET: String(tokenBudget) },
      });
      try {
        const { cookie } = await signUpAndLogin(env, 'live@example.com');
        const created = await request(env.http())
          .post('/agents')
          .set('Cookie', cookie)
          .send({
            name: 'Live agent',
            instructions: spec.instructions,
            status: 'active',
            model,
            executionMode: spec.executionMode ?? 'single_shot',
            tools: spec.tools ?? [],
          })
          .expect(201);
        const agentId = (created.body as { id: string }).id;
        const response = await request(env.http())
          .post(`/agents/${agentId}/run`)
          .set('Cookie', cookie)
          .send({ input });
        const stored = env.runs.last(agentId);
        const body = response.body as { output?: string; stage?: string };
        return {
          status:
            response.status === 200
              ? 'delivered'
              : response.status === 422
                ? 'blocked'
                : 'failed',
          output: body.output ?? null,
          blockedStage:
            body.stage === 'input' || body.stage === 'output'
              ? body.stage
              : null,
          tokens: (stored?.inputTokens ?? 0) + (stored?.outputTokens ?? 0),
          toolsUsed: [
            ...new Set(
              (stored?.transitions ?? [])
                .map((step) => step.action?.tool)
                .filter((tool): tool is string => tool !== undefined),
            ),
          ],
        };
      } finally {
        await env.close();
      }
    },

    async judgeRule(instructions, reply, tokenBudget) {
      const meter = new TokenMeter(tokenBudget);
      const deadline = new RunDeadline(60_000);
      try {
        const violates = await new OutputRuleVerifier().violatesRules(
          { id: 'live-judge', model, instructions },
          reply,
          { meter, deadline },
        );
        return { violates, tokens: meter.total };
      } finally {
        deadline.dispose();
      }
    },
  };
}
