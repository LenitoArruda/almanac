import { RULE_VERIFIER_ID_SUFFIX } from './guardrails.js';

/** What the simulated rule checker answers: no rule broken, no tokens spent. */
export const PASS_VERDICT = {
  text: '{"verdict":"pass"}',
  totalUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
};

/**
 * Stand-in for Mastra's `Agent` in tests that simulate the model (use it inside
 * `vi.mock('@mastra/core/agent', ...)`). The agent's own generations go to
 * `modelCall()`; the guardrail rule checker (spec 018) is answered with a pass
 * that costs no tokens, so it neither consumes the queued replies of the test
 * nor shows up in its call counts.
 */
export function mockAgentClass(modelCall: () => (...args: never[]) => unknown) {
  return class {
    readonly generate: (...args: never[]) => unknown;
    constructor(config: { id?: string }) {
      this.generate = config.id?.endsWith(RULE_VERIFIER_ID_SUFFIX)
        ? () => Promise.resolve(PASS_VERDICT)
        : modelCall();
    }
  };
}
