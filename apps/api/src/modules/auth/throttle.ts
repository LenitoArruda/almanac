/** Time source, injectable so tests and evals never wait for real time. */
export type Clock = () => number;

type Entry = { failures: number; windowStart: number; lockedUntil: number };

const PRUNE_ABOVE = 10_000;

/**
 * Login lockout (spec 016, CA4): `maxFailures` consecutive failures within the
 * window lock the key for `lockMs`, even for the right password. In memory,
 * per process. Keys are emails, whether or not the account exists, so the
 * lockout reveals nothing about which accounts exist.
 */
export class LoginThrottle {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly maxFailures: number,
    private readonly windowMs: number,
    private readonly lockMs: number,
    private readonly now: Clock = Date.now,
  ) {}

  isLocked(key: string): boolean {
    const entry = this.entries.get(key);
    if (!entry) return false;
    if (entry.lockedUntil > this.now()) return true;
    if (entry.lockedUntil > 0) this.entries.delete(key);
    return false;
  }

  recordFailure(key: string): void {
    const now = this.now();
    this.prune(now);
    let entry = this.entries.get(key);
    if (!entry || now - entry.windowStart > this.windowMs) {
      entry = { failures: 0, windowStart: now, lockedUntil: 0 };
      this.entries.set(key, entry);
    }
    entry.failures += 1;
    if (entry.failures >= this.maxFailures) {
      entry.lockedUntil = now + this.lockMs;
    }
  }

  recordSuccess(key: string): void {
    this.entries.delete(key);
  }

  private prune(now: number): void {
    if (this.entries.size < PRUNE_ABOVE) return;
    for (const [key, entry] of this.entries) {
      const expired =
        entry.lockedUntil > 0
          ? entry.lockedUntil <= now
          : now - entry.windowStart > this.windowMs;
      if (expired) this.entries.delete(key);
    }
  }
}

/** Fixed-window counter, used to limit account creation per origin. */
export class RateLimiter {
  private readonly windows = new Map<
    string,
    { start: number; count: number }
  >();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: Clock = Date.now,
  ) {}

  /** Counts one attempt; false when the limit for the window is exceeded. */
  tryConsume(key: string): boolean {
    const now = this.now();
    this.prune(now);
    let window = this.windows.get(key);
    if (!window || now - window.start >= this.windowMs) {
      window = { start: now, count: 0 };
      this.windows.set(key, window);
    }
    window.count += 1;
    return window.count <= this.limit;
  }

  /** True when the window of `key` already reached the limit (without counting). */
  isExhausted(key: string): boolean {
    const window = this.windows.get(key);
    return (
      window !== undefined &&
      this.now() - window.start < this.windowMs &&
      window.count >= this.limit
    );
  }

  private prune(now: number): void {
    if (this.windows.size < PRUNE_ABOVE) return;
    for (const [key, window] of this.windows) {
      if (now - window.start >= this.windowMs) this.windows.delete(key);
    }
  }
}
