import { describe, expect, it } from 'vitest';
import {
  describeEnabledTools,
  effectiveToolIds,
  executeTool,
} from '../tools/tools.registry.js';
import { buildPerception } from './agent-runtime.service.js';

const ALL = [
  'web_search',
  'openai',
  'get_temperature',
  'run_command',
  'memory.save',
];

describe('RAG-only mode (spec 013, CA23-CA24)', () => {
  it('drops external lookup tools when any rag.* tool is enabled', () => {
    expect(effectiveToolIds([...ALL, 'rag.search'])).toEqual([
      'run_command',
      'memory.save',
      'rag.search',
    ]);
    expect(effectiveToolIds([...ALL, 'rag.list_sources'])).not.toContain(
      'web_search',
    );
  });

  it('keeps every tool when no rag.* tool is enabled', () => {
    expect(effectiveToolIds(ALL)).toEqual(ALL);
  });

  it('does not offer external tools to the model nor let them run', async () => {
    const active = effectiveToolIds([...ALL, 'rag.search']);
    expect(describeEnabledTools(active).map((t) => t.id)).not.toContain(
      'web_search',
    );
    await expect(
      executeTool(active, 'web_search', { query: 'x' }),
    ).rejects.toThrow(/not enabled/);
  });

  it('tells the model to answer only from the RAG and to cite the source file (CA24)', () => {
    const prompt = buildPerception(
      'What is the policy?',
      [],
      describeEnabledTools(['rag.search']),
    );
    expect(prompt).toMatch(/ONLY the rag\.\* tools/);
    expect(prompt).toMatch(/name the source document/);
    expect(prompt).toMatch(/file name or text title/);
    expect(prompt).toMatch(/did not find it in the RAG/);
  });

  it('adds no restriction without rag tools', () => {
    const prompt = buildPerception(
      'Hi',
      [],
      describeEnabledTools(['web_search']),
    );
    expect(prompt).not.toMatch(/KNOWLEDGE SOURCE/);
  });
});
