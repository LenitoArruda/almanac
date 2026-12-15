import { defineConfig } from 'vitest/config';
import EvalReporter from './evals/reporter.js';

// The live evals (spec 019, CA6): the same platform, a real model, real tokens.
// Never part of `bun run evals` or `bun run test`; started on purpose with
// `bun run evals:live`. The global setup refuses to start unless EVALS_LIVE=true
// and prints the cost warning, and the session stops at the token ceiling.
// There is no setup file that blocks the network: the model needs it.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['evals/live/**/*.live.ts'],
    globalSetup: ['./evals/live/live-setup.ts'],
    reporters: [new EvalReporter()],
    // Cases run one after the other: the ceiling counts tokens in order.
    fileParallelism: false,
    maxConcurrency: 1,
  },
});
