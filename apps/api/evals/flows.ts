/**
 * The functional flows the eval suite must cover (spec 019, CA1). A test claims
 * a flow by starting its title with `[flow:<name>]`, and a tool by `[tool:<id>]`;
 * `flow-coverage.eval.ts` fails when a flow listed here, or a tool of the registry,
 * has no test. Adding a flow to the product means adding it here and writing
 * its case.
 */
export const REQUIRED_FLOWS = [
  'agent-create',
  'agent-read',
  'agent-update',
  'agent-delete',
  'run-single-shot',
  'run-loop',
  'memory-long-term',
  'memory-short-term',
  'rag-ingest',
  'rag-search',
  'approval-approve',
  'approval-reject',
  'cache',
  'chain',
  'webhook',
  'cron',
  'mcp-agents',
  'chat',
  'personal-ai',
  'telemetry',
] as const;
