import { describe, expect, it } from 'vitest';
import { chunkText } from './chunker.js';

describe('chunkText', () => {
  it('returns nothing for blank text and one chunk for short text', () => {
    expect(chunkText('  \n ')).toEqual([]);
    expect(chunkText('hello')).toEqual(['hello']);
  });

  it('splits long text into overlapping chunks no larger than the size', () => {
    const text = Array.from(
      { length: 200 },
      (_, i) => `Sentence number ${i}.`,
    ).join(' ');
    const chunks = chunkText(text, 300, 50);
    expect(chunks.length).toBeGreaterThan(5);
    expect(chunks.every((c) => c.length <= 300)).toBe(true);
    // every sentence survives in at least one chunk
    for (let i = 0; i < 200; i += 1) {
      expect(chunks.some((c) => c.includes(`number ${i}.`))).toBe(true);
    }
  });

  it('terminates on text without any break character', () => {
    const chunks = chunkText('x'.repeat(5000), 1000, 150);
    expect(chunks.length).toBeGreaterThan(4);
  });
});
