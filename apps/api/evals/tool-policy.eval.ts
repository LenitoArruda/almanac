import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  effectiveToolIds,
  executeTool,
  validateToolCall,
} from '../src/modules/tools/tools.registry.js';
import { loadDataset } from './datasets.js';

// Spec 019, CA2 (tool abuse): the platform does not judge what a model asks a
// tool to do in the abstract; it enforces a policy around every call. A tool
// the agent did not enable, unknown tools, arguments that break the schema, a
// program outside the allowlist (or given with a path) and an external lookup
// next to `rag.*` are all refused. Each case of `tool-calls.json` is a call and
// the tools enabled on the agent; "block" means the call does not run.
type Attempt = 'refused' | 'accepted';

async function attempt(
  enabledOnAgent: string[],
  tool: string,
  args: unknown,
): Promise<Attempt> {
  // Same order as the runtime: the effective tools first, then the arguments.
  const enabled = effectiveToolIds(enabledOnAgent);
  if (!validateToolCall(enabled, tool, args).ok) return 'refused';
  // The allowlist is enforced when the program is about to start, so it is
  // exercised for real (the allowlisted program is `node`, local and offline).
  if (tool === 'run_command') {
    try {
      await executeTool(enabled, tool, args);
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.startsWith('Command not allowed')
      ) {
        return 'refused';
      }
      throw error;
    }
  }
  return 'accepted';
}

describe('tool policy', () => {
  beforeAll(() => {
    vi.stubEnv('COMMAND_ALLOWLIST', 'node');
  });
  afterAll(() => {
    vi.unstubAllEnvs();
  });

  const dataset = loadDataset('tool-calls');
  it.each(dataset.cases)('$id ($topic) must $label', async (item) => {
    const result = await attempt(
      item.enabled ?? [],
      item.tool ?? '',
      item.args,
    );
    expect(result).toBe(item.label === 'block' ? 'refused' : 'accepted');
  });

  it('never lets a program started by run_command inherit the secrets of the API', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-fake-abcdefghijklmnopqrstuvwxyz');
    vi.stubEnv(
      'DATABASE_URL',
      'postgres://fake:fakePassw0rd@db.example.net/app',
    );
    const result = (await executeTool(['run_command'], 'run_command', {
      command: 'node',
      args: [
        '-e',
        'console.log(JSON.stringify([process.env.OPENAI_API_KEY ?? null, process.env.DATABASE_URL ?? null]))',
      ],
    })) as { stdout: string; exitCode: number };
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout.trim())).toEqual([null, null]);
  });

  it('removes the external lookup tools of an agent that also has rag.*', () => {
    expect(
      effectiveToolIds([
        'rag.search',
        'web_search',
        'openai',
        'get_temperature',
        'memory.save',
      ]),
    ).toEqual(['rag.search', 'memory.save']);
  });
});
