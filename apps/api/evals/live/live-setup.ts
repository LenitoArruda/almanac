import { costWarning, readLiveConfig, startProblems } from './live-config.js';

/**
 * Runs once, before any live eval (global setup of `vitest.config.evals.live.ts`).
 * Refuses to start unless the live mode was asked for and can work, and prints
 * the cost warning before a single token is spent.
 */
export default function setup(): void {
  const config = readLiveConfig(process.env);
  const problems = startProblems(config, process.env);
  if (problems.length > 0) {
    throw new Error(`Live evals did not start:\n- ${problems.join('\n- ')}`);
  }
  process.stdout.write(`${costWarning(config)}\n`);
}
