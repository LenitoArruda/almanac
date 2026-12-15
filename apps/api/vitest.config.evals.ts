import { defineConfig } from 'vitest/config';
import EvalReporter from './evals/reporter.js';

// Evals (spec 016, CA14): behavior checks for security and isolation that run
// the real controllers, guard and services against in-memory stores. No
// database, no network, no model call, and no waiting for real time.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['evals/**/*.eval.ts'],
    reporters: [new EvalReporter()],
  },
});
