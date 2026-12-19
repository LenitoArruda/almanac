import { describe, expect, it } from 'vitest';
import { splitIntoChunks } from './chat.service.js';

describe('splitIntoChunks', () => {
  it('keeps short text whole and never loses a character', () => {
    expect(splitIntoChunks('hello')).toEqual(['hello']);
    const long = 'The quick brown fox jumps over the lazy dog. '.repeat(10);
    const chunks = splitIntoChunks(long);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.join('')).toBe(long);
    expect(chunks.every((chunk) => chunk.length <= 48)).toBe(true);
  });

  it('cuts a long word without spaces and keeps newlines', () => {
    const word = 'x'.repeat(130);
    expect(splitIntoChunks(word).join('')).toBe(word);
    expect(splitIntoChunks('a\n\nb').join('')).toBe('a\n\nb');
    expect(splitIntoChunks('')).toEqual([]);
  });
});
