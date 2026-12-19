import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import EvalReporter from '../reporter.js';

// The eval reporter on the fixtures of `evals/suite.spec.ts`.
export default defineConfig({
  test: {
    globals: true,
    root: fileURLToPath(new URL('../../', import.meta.url)),
    include: ['evals/fixtures/*.fixture.ts'],
    reporters: [new EvalReporter()],
  },
});
