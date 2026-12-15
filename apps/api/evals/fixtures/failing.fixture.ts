import { describe, expect, it } from 'vitest';

// Used only by `evals/suite.spec.ts`, which runs it through the real reporter to
// prove the gate: an eval that fails on purpose must make the command fail and
// be named in the report. The name does not end in `.eval.ts`, so the real eval
// run never picks it up.
describe('fixture', () => {
  it('passes', () => {
    expect(1 + 1).toBe(2);
  });
  it('fails on purpose', () => {
    expect('a security case that regressed').toBe('a security case that held');
  });
});
