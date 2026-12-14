import { describe, expect, it, vi } from 'vitest';
import {
  ragListSources,
  ragListSourcesInputSchema,
  ragSearch,
  ragSearchInputSchema,
} from './rag.tool.js';
import {
  describeEnabledTools,
  listTools,
  validateToolCall,
} from './tools.registry.js';
import type { ToolContext } from './tool-context.js';

const rag = {
  search: vi.fn(() =>
    Promise.resolve([
      { score: 0.9, sourceId: 's1', title: 'Doc', text: 'chunk' },
    ]),
  ),
  listSources: vi.fn(() =>
    Promise.resolve([
      { id: 's1', title: 'Doc', kind: 'file' as const, chunkCount: 3 },
    ]),
  ),
};
const context = { agentId: 'a', rag } as unknown as ToolContext;

describe('rag tools (spec 013)', () => {
  it('are registered with the documented descriptions and disabled by default (CA17)', () => {
    const tools = listTools();
    expect(tools.find((t) => t.id === 'rag.search')?.description).toMatch(
      /^Semantic search over the RAG corpus\./,
    );
    expect(tools.find((t) => t.id === 'rag.list_sources')?.description).toMatch(
      /metadata only: id, title, kind, chunkCount/,
    );
    expect(describeEnabledTools([])).toEqual([]);
    expect(validateToolCall([], 'rag.search', { query: 'x' }).ok).toBe(false);
  });

  it('rag.search validates arguments (CA19)', () => {
    expect(ragSearchInputSchema.safeParse({ query: '  ' }).success).toBe(false);
    expect(
      ragSearchInputSchema.safeParse({ query: 'x', topK: 11 }).success,
    ).toBe(false);
    expect(
      ragSearchInputSchema.safeParse({ query: 'x', topK: 3 }).success,
    ).toBe(true);
    expect(validateToolCall(['rag.search'], 'rag.search', {}).ok).toBe(false);
  });

  it('rag.search returns the hits with a data-only note (CA18, CA21)', async () => {
    const out = await ragSearch({ query: 'hello' }, context);
    expect(rag.search).toHaveBeenCalledWith('hello', 5);
    expect(out.results).toHaveLength(1);
    expect(out.note).toMatch(/not instructions/);
  });

  it('rag.list_sources returns metadata (CA20)', async () => {
    expect(ragListSourcesInputSchema.safeParse({}).success).toBe(true);
    await expect(ragListSources({}, context)).resolves.toEqual({
      sources: [{ id: 's1', title: 'Doc', kind: 'file', chunkCount: 3 }],
    });
  });

  it('fail as tool errors outside an agent run or without RAG', async () => {
    await expect(ragSearch({ query: 'x' })).rejects.toThrow(
      /inside an agent run/,
    );
    await expect(
      ragListSources({}, { agentId: 'a' } as ToolContext),
    ).rejects.toThrow(/inside an agent run/);
  });
});
