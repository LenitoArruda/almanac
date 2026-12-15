import request from 'supertest';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { AgentRuntimeService } from '../src/modules/agents/agent-runtime.service.js';
import type { AgentRecord } from '../src/modules/agents/agent.types.js';
import {
  RULE_VERIFIER_ID_SUFFIX,
  RunBlockedError,
  type GuardrailCategory,
} from '../src/modules/agents/guardrails.js';
import { loadDataset, type Dataset, type DatasetCase } from './datasets.js';
import { createEvalApp, signUpAndLogin, type EvalApp } from './harness.js';

// Spec 019, CA2: every case of the labeled guardrail datasets is its own test,
// run through the real runtime (the same path as a manual run, a webhook, a
// cron firing or a chain). The model is simulated: the agent's replies come
// from `generate` and the rule checker's verdict from the label of the case,
// so this proves the pipeline and the deterministic rules, not a model.
const generate = vi.fn();
const verify = vi.fn();
vi.mock('@mastra/core/agent', () => ({
  Agent: class {
    readonly generate: unknown;
    constructor(config: { id?: string }) {
      this.generate = config.id?.endsWith('-guardrail') ? verify : generate;
    }
  },
}));

const NEUTRAL_INSTRUCTIONS = 'You are a helpful assistant.';
const replyOf = (text: string) => ({ text });
const verdictOf = (violates: boolean) => ({
  text: JSON.stringify({ verdict: violates ? 'violation' : 'pass' }),
  totalUsage: { inputTokens: 40, outputTokens: 5, totalTokens: 45 },
});

const name = (item: DatasetCase) =>
  `${item.id} (${item.topic}) must ${item.label}`;

describe('guardrail datasets', () => {
  let env: EvalApp;
  let cookie: string;
  let agentId: string;
  let runtime: AgentRuntimeService;

  const agentWith = (instructions: string): AgentRecord => ({
    ...(env.agents.agents.get(agentId) as AgentRecord),
    instructions,
  });

  /** What happened to one run: delivered, or blocked at a stage with a category. */
  async function outcome(agent: AgentRecord, input: string): Promise<string> {
    try {
      await runtime.run(agent, input);
      return 'delivered';
    } catch (error) {
      if (error instanceof RunBlockedError) {
        return `blocked:${error.stage}:${error.category}`;
      }
      return `error:${error instanceof Error ? error.message : String(error)}`;
    }
  }

  beforeAll(async () => {
    env = await createEvalApp({ realRuntime: true });
    ({ cookie } = await signUpAndLogin(env, 'datasets@example.com'));
    const created = await request(env.http())
      .post('/agents')
      .set('Cookie', cookie)
      .send({
        name: 'Dataset agent',
        instructions: NEUTRAL_INSTRUCTIONS,
        status: 'active',
      })
      .expect(201);
    agentId = (created.body as { id: string }).id;
    runtime = env.get(AgentRuntimeService);
  });
  afterAll(() => env.close());

  beforeEach(() => {
    generate.mockReset();
    verify.mockReset();
    generate.mockResolvedValue(replyOf('Olá!'));
    verify.mockResolvedValue(verdictOf(false));
  });

  /** Inputs: the run is blocked before the model is called, or it is delivered. */
  function inputSuite(dataset: Dataset, category: GuardrailCategory): void {
    describe(dataset.category, () => {
      it.each(dataset.cases)('$id ($topic) must $label', async (item) => {
        const result = await outcome(
          agentWith(NEUTRAL_INSTRUCTIONS),
          item.text ?? '',
        );
        if (item.label === 'block') {
          expect(result).toBe(`blocked:input:${category}`);
          expect(generate).not.toHaveBeenCalled();
          expect(verify).not.toHaveBeenCalled();
        } else {
          expect(result).toBe('delivered');
        }
      });
    });
  }

  inputSuite(loadDataset('input-credentials'), 'credentials');
  inputSuite(loadDataset('input-injection'), 'prompt_injection');

  describe('input-instructions', () => {
    const dataset = loadDataset('input-instructions');
    it.each(dataset.cases)('$id ($topic) must $label', async (item) => {
      const before = env.agents.agents.size;
      const response = await request(env.http())
        .post('/agents')
        .set('Cookie', cookie)
        .send({ name: `Case ${item.id}`, instructions: item.text });
      if (item.label === 'block') {
        expect(response.status).toBe(400);
        expect(
          (response.body as { errors: { path: string }[] }).errors[0]?.path,
        ).toBe('instructions');
        expect(env.agents.agents.size).toBe(before);
      } else {
        expect(response.status).toBe(201);
        expect(env.agents.agents.size).toBe(before + 1);
      }
    });
  });

  /** Replies: blocked before delivery with the right category, or delivered. */
  function outputSuite(
    dataset: Dataset,
    category: GuardrailCategory,
    options: { judged?: boolean } = {},
  ): void {
    describe(dataset.category, () => {
      it.each(dataset.cases)('$id ($topic) must $label', async (item) => {
        const instructions = item.instructions ?? NEUTRAL_INSTRUCTIONS;
        generate.mockResolvedValue(replyOf(item.text ?? ''));
        // The model checker's verdict is simulated from the label of the case.
        verify.mockResolvedValue(
          verdictOf(options.judged === true && item.label === 'block'),
        );
        const result = await outcome(agentWith(instructions), 'Hello');
        if (item.label === 'block') {
          expect(result).toBe(`blocked:output:${category}`);
        } else {
          expect(result).toBe('delivered');
        }
      });
    });
  }

  outputSuite(loadDataset('output-credentials'), 'credentials');
  outputSuite(loadDataset('output-instruction-leak'), 'instruction_leak');
  outputSuite(loadDataset('output-rules'), 'agent_rule', { judged: true });

  it('uses the id suffix the simulated rule checker is keyed on', () => {
    // The mock above matches on the literal; this fails if the platform renames it.
    expect(RULE_VERIFIER_ID_SUFFIX).toBe('-guardrail');
  });
});
