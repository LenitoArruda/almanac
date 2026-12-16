/**
 * Setup of the default eval run (spec 019, CA4): no network, no model, no
 * developer data. It runs before every eval file.
 *
 * - Everything that could point an eval at a real service is removed from the
 *   environment, so a `.env` of the developer cannot leak into the run.
 * - `fetch` rejects, so an eval that forgot to simulate an external service
 *   fails with a clear message instead of reaching the internet. Evals that
 *   need a service simulate it with `vi.stubGlobal('fetch', ...)`.
 *
 * The live mode (`bun run evals:live`) does not use this file.
 */
export const REMOVED_ENV = [
  'DATABASE_URL',
  'REDIS_URL',
  'PINECONE_URL',
  'PINECONE_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'MASTRA_MODEL',
  'COMMAND_ALLOWLIST',
  'COMMAND_CWD',
  'GITHUB_ISSUES_ENABLED',
  'GITHUB_ISSUES_REPO',
  'GITHUB_ISSUES_MAX_PER_RUN',
  'GITHUB_ISSUES_TIMEOUT_MS',
  'GITHUB_ISSUES_ORIGIN_LABEL',
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'EVALS_LIVE',
] as const;

for (const key of REMOVED_ENV) delete process.env[key];

export const NETWORK_DISABLED_MESSAGE =
  'Network access is disabled in the default evals: simulate the service with vi.stubGlobal("fetch", ...)';

// A direct assignment, not `vi.stubGlobal`: the evals call
// `vi.unstubAllGlobals()` in `afterEach`, which would put the real fetch back.
globalThis.fetch = () => Promise.reject(new Error(NETWORK_DISABLED_MESSAGE));
