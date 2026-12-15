import { describe, expect, it } from 'vitest';
import { LimitReachedError } from './run-limits.config.js';
import { TokenMeter, estimateTokens } from './run-meter.js';

describe('TokenMeter (CA3/CA4)', () => {
  it('records provider counts as they are', () => {
    const meter = new TokenMeter(1000);
    meter.record(
      { inputTokens: 100, outputTokens: 40 },
      { input: 9, output: 9 },
    );
    expect(meter.tokens).toEqual({
      inputTokens: 100,
      outputTokens: 40,
      estimated: false,
    });
    expect(meter.total).toBe(140);
  });

  it('estimates conservatively and marks it when the provider reports nothing', () => {
    const meter = new TokenMeter(1000);
    meter.record(undefined, { input: 300, output: 90 });
    expect(meter.tokens).toEqual({
      inputTokens: 100,
      outputTokens: 30,
      estimated: true,
    });
    expect(estimateTokens(10)).toBe(4);
  });

  it('splits a lone total and marks it estimated', () => {
    const meter = new TokenMeter(1000);
    meter.record({ totalTokens: 200 }, { input: 0, output: 30 });
    expect(meter.tokens).toEqual({
      inputTokens: 190,
      outputTokens: 10,
      estimated: true,
    });
    expect(meter.total).toBe(200);
  });

  it('ignores invalid counts and falls back to the estimate', () => {
    const meter = new TokenMeter(1000);
    meter.record(
      { inputTokens: Number.NaN, outputTokens: -1 },
      { input: 3, output: 3 },
    );
    expect(meter.tokens.estimated).toBe(true);
    expect(meter.total).toBe(2);
  });

  it('stops new calls once the budget is reached, not before', () => {
    const meter = new TokenMeter(100);
    meter.record(
      { inputTokens: 60, outputTokens: 39 },
      { input: 0, output: 0 },
    );
    expect(() => meter.ensureAvailable()).not.toThrow();
    meter.record({ inputTokens: 1, outputTokens: 0 }, { input: 0, output: 0 });
    expect(() => meter.ensureAvailable()).toThrowError(LimitReachedError);
    try {
      meter.ensureAvailable();
    } catch (error) {
      expect((error as LimitReachedError).reason).toBe('token budget reached');
    }
  });
});
