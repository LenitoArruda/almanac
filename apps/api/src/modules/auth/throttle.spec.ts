import { describe, expect, it } from 'vitest';
import { LoginThrottle, RateLimiter } from './throttle.js';

const MIN = 60_000;

describe('LoginThrottle (spec 016, CA4)', () => {
  it('locks after 5 consecutive failures and unlocks after the lock time', () => {
    let now = 0;
    const throttle = new LoginThrottle(5, 15 * MIN, 15 * MIN, () => now);
    for (let i = 0; i < 4; i += 1) {
      throttle.recordFailure('a@b.c');
      expect(throttle.isLocked('a@b.c')).toBe(false);
    }
    throttle.recordFailure('a@b.c');
    expect(throttle.isLocked('a@b.c')).toBe(true);

    now += 14 * MIN;
    expect(throttle.isLocked('a@b.c')).toBe(true);
    now += 2 * MIN;
    expect(throttle.isLocked('a@b.c')).toBe(false);
  });

  it('counts failures per key and a success resets the counter', () => {
    const throttle = new LoginThrottle(2, 15 * MIN, 15 * MIN, () => 0);
    throttle.recordFailure('a');
    throttle.recordSuccess('a');
    throttle.recordFailure('a');
    expect(throttle.isLocked('a')).toBe(false);
    throttle.recordFailure('b');
    throttle.recordFailure('b');
    expect(throttle.isLocked('b')).toBe(true);
    expect(throttle.isLocked('a')).toBe(false);
  });

  it('forgets failures older than the window', () => {
    let now = 0;
    const throttle = new LoginThrottle(2, 15 * MIN, 15 * MIN, () => now);
    throttle.recordFailure('a');
    now += 16 * MIN;
    throttle.recordFailure('a');
    expect(throttle.isLocked('a')).toBe(false);
  });
});

describe('RateLimiter', () => {
  it('allows up to the limit per window and then refuses', () => {
    let now = 0;
    const limiter = new RateLimiter(3, 60 * MIN, () => now);
    expect([1, 2, 3, 4].map(() => limiter.tryConsume('ip'))).toEqual([
      true,
      true,
      true,
      false,
    ]);
    expect(limiter.tryConsume('other')).toBe(true);
    now += 61 * MIN;
    expect(limiter.tryConsume('ip')).toBe(true);
  });
});
