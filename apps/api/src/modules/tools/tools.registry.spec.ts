import { describe, expect, it } from 'vitest';
import {
  buildMastraTools,
  executeTool,
  isKnownToolId,
  listTools,
  validateToolCall,
} from './tools.registry.js';
import type { ToolContext } from './tool-context.js';

describe('tools registry', () => {
  it('lists every tool with its parameters', () => {
    const tools = listTools();
    expect(tools.map((t) => t.id)).toEqual([
      'get_temperature',
      'run_command',
      'web_search',
      'openai',
      'os.shell',
      'memory.save',
      'memory.forget',
      'memory.recall',
      'memory.soft.save',
      'rag.search',
      'rag.list_sources',
      'github.create_issue',
    ]);
    expect(tools[0]?.parameters.map((p) => [p.name, p.type])).toEqual([
      ['latitude', 'number'],
      ['longitude', 'number'],
    ]);
    expect(tools[0]?.parameters.every((p) => p.description.length > 0)).toBe(
      true,
    );
  });

  it('knows valid ids and builds only the enabled tools', () => {
    expect(isKnownToolId('get_temperature')).toBe(true);
    expect(isKnownToolId('nope')).toBe(false);
    expect(Object.keys(buildMastraTools([]))).toEqual([]);
    expect(Object.keys(buildMastraTools(['get_temperature', 'nope']))).toEqual([
      'get_temperature',
    ]);
  });

  it('describes the four memory tools like the product reference (CA1)', () => {
    const memory = listTools().filter((t) => t.id.startsWith('memory.'));
    expect(memory.map((t) => [t.id, t.name])).toEqual([
      ['memory.save', 'memory.save'],
      ['memory.forget', 'memory.forget'],
      ['memory.recall', 'memory.recall'],
      ['memory.soft.save', 'memory.soft.save'],
    ]);
    expect(memory[0]?.description).toMatch(
      /fails if the agent already has 100/,
    );
    expect(memory[1]?.description).toMatch(/Idempotent if missing/);
    expect(memory[3]?.description).toMatch(/current run only/);
    expect(memory[0]?.parameters.map((p) => p.name)).toEqual(['key', 'value']);
    expect(memory[1]?.parameters.map((p) => p.name)).toEqual(['key']);
  });

  it('lists github.create_issue with its parameters and warns that it publishes content (spec 020, CA10)', () => {
    const tool = listTools().find((t) => t.id === 'github.create_issue');
    expect(tool?.parameters.map((p) => p.name)).toEqual([
      'title',
      'body',
      'labels',
    ]);
    expect(tool?.parameters.every((p) => p.description.length > 0)).toBe(true);
    expect(tool?.description).toMatch(/shared place/);
    expect(tool?.description).toMatch(/trigger other agents/);
    expect(tool?.parameters.map((p) => p.name)).not.toContain('repo');
  });

  it('only runs github.create_issue when enabled on the agent, and refuses unknown fields (spec 020, CA3, CA10)', async () => {
    expect(
      validateToolCall([], 'github.create_issue', { title: 'x' }),
    ).toMatchObject({ ok: false });
    expect(
      validateToolCall(['github.create_issue'], 'github.create_issue', {
        title: 'x',
        repo: 'other/repo',
      }),
    ).toMatchObject({ ok: false });
    expect(
      validateToolCall(['github.create_issue'], 'github.create_issue', {
        title: 'x',
      }),
    ).toMatchObject({ ok: true });
    // Outside a run (no quota) it refuses even when enabled.
    await expect(
      executeTool(['github.create_issue'], 'github.create_issue', {
        title: 'x',
      }),
    ).rejects.toThrow(/inside an agent run/);
  });

  describe('memory tools', () => {
    function makeContext() {
      const calls: string[] = [];
      const context: ToolContext = {
        agentId: 'agent-1',
        memory: {
          save: async (key, value) => {
            calls.push(`save ${key}=${value}`);
            return { key, replaced: false };
          },
          forget: async (key) => {
            calls.push(`forget ${key}`);
            return { key, deleted: true };
          },
          recall: async (key) => {
            calls.push(`recall ${key}`);
            return { key, found: true, value: 'v' };
          },
          saveNote: (key, value) => {
            calls.push(`note ${key}=${value}`);
            return { key, replaced: false };
          },
        },
      };
      return { calls, context };
    }

    it('runs each tool against the run memory', async () => {
      const { calls, context } = makeContext();
      const ids = [
        'memory.save',
        'memory.forget',
        'memory.recall',
        'memory.soft.save',
      ];
      await expect(
        executeTool(ids, 'memory.save', { key: 'a', value: 'b' }, context),
      ).resolves.toEqual({ saved: true, key: 'a', replaced: false });
      await expect(
        executeTool(ids, 'memory.forget', { key: 'a' }, context),
      ).resolves.toEqual({ forgotten: true, key: 'a', existed: true });
      await expect(
        executeTool(ids, 'memory.recall', { key: 'a' }, context),
      ).resolves.toEqual({ key: 'a', found: true, value: 'v' });
      await expect(
        executeTool(ids, 'memory.soft.save', { key: 'n', value: 'x' }, context),
      ).resolves.toEqual({
        saved: true,
        scope: 'run',
        key: 'n',
        replaced: false,
      });
      expect(calls).toEqual(['save a=b', 'forget a', 'recall a', 'note n=x']);
    });

    it('only runs the tools enabled for the agent, independently (CA1)', async () => {
      const { context } = makeContext();
      await expect(
        executeTool(
          ['memory.recall'],
          'memory.save',
          { key: 'a', value: 'b' },
          context,
        ),
      ).rejects.toThrow(/not enabled/);
      await expect(
        executeTool(['memory.recall'], 'memory.recall', { key: 'a' }, context),
      ).resolves.toMatchObject({ found: true });
    });

    it('refuses to run outside an agent run', async () => {
      await expect(
        executeTool(['memory.recall'], 'memory.recall', { key: 'a' }),
      ).rejects.toThrow(/inside an agent run/);
    });

    it('rejects arguments that do not match the schema', async () => {
      const { context } = makeContext();
      await expect(
        executeTool(['memory.save'], 'memory.save', { key: 'a' }, context),
      ).rejects.toThrow(/invalid arguments/);
    });
  });
});
