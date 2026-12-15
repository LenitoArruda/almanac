import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LimitReachedError } from './run-limits.config.js';
import { RunDeadline } from './run-deadline.js';

describe('RunDeadline (CA6)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('rejects a call that never settles when the limit is reached and aborts the signal', async () => {
    const deadline = new RunDeadline(1000);
    const never = new Promise<string>(() => undefined);
    const raced = deadline.race(never);
    const outcome = raced.catch((error: unknown) => error);
    await vi.advanceTimersByTimeAsync(999);
    expect(deadline.signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const error = await outcome;
    expect(error).toBeInstanceOf(LimitReachedError);
    expect((error as LimitReachedError).reason).toBe('time limit reached');
    expect(deadline.signal.aborted).toBe(true);
    expect(deadline.signal.reason).toBeInstanceOf(LimitReachedError);
  });

  it('passes through results and errors that arrive in time', async () => {
    const deadline = new RunDeadline(1000);
    await expect(deadline.race(Promise.resolve(7))).resolves.toBe(7);
    await expect(
      deadline.race(Promise.reject(new Error('boom'))),
    ).rejects.toThrow('boom');
    deadline.dispose();
    await vi.advanceTimersByTimeAsync(5000);
    expect(deadline.expired).toBe(false);
  });

  it('refuses new work after the limit and swallows the abandoned promise', async () => {
    const deadline = new RunDeadline(10);
    await vi.advanceTimersByTimeAsync(10);
    const late = Promise.reject(new Error('late failure'));
    await expect(deadline.race(late)).rejects.toBeInstanceOf(LimitReachedError);
    expect(() => deadline.ensureAlive()).toThrowError(LimitReachedError);
  });
});
