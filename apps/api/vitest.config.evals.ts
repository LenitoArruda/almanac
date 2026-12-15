import { defineConfig } from 'vitest/config';
import EvalReporter from './evals/reporter.js';

// Evals (spec 016, CA14; spec 019): behavior checks for security, isolation and
// the main flows that run the real controllers, guard and services against
// in-memory stores. No database, no network, no model call, no cost and no
// waiting for real time. The optional live mode has its own config
// (`vitest.config.evals.live.ts`) and is never part of this run.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['evals/**/*.eval.ts'],
    setupFiles: ['./evals/setup.ts'],
    reporters: [new EvalReporter()],
  },
});
