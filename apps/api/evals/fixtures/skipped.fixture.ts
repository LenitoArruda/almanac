import { describe, expect, it } from 'vitest';

// A case that does not run is a gap: the gate must fail even though nothing failed.
describe('fixture', () => {
  it('passes', () => {
    expect(1 + 1).toBe(2);
  });
  it.skip('is switched off', () => {
    expect(true).toBe(false);
  });
});
