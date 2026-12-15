import { afterAll, describe, expect, it } from 'vitest';
import { TokenCeiling } from './live-budget.js';
import { buildLiveCases } from './live-cases.js';
import { readLiveConfig } from './live-config.js';
import { LiveSession } from './live-runner.js';
import { createRuntimeTarget } from './live-target.js';

// Spec 019, CA6: the optional live mode. Not part of `bun run evals` (that run
// only includes `*.eval.ts`); started with `bun run evals:live`, which asks for
// `EVALS_LIVE=true`, warns about the cost and stops at the token ceiling.
const config = readLiveConfig(process.env);
const session = new LiveSession(new TokenCeiling(config.tokenCeiling));
const cases = buildLiveCases(createRuntimeTarget(config.model));

describe('live', () => {
  afterAll(() => {
    process.stdout.write(`${session.summary()}\n`);
  });

  it.each(cases)(
    '$group: $id',
    async (liveCase) => {
      const result = await session.run(liveCase);
      expect(result.status, result.detail).toBe('passed');
    },
    120_000,
  );
});
