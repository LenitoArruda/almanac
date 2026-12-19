import { LimitReachedError, TIME_LIMIT_REASON } from './run-limits.config.js';

/**
 * Hard time limit of one run (spec 017, CA6). When it expires the signal is
 * aborted (cooperative calls such as the model request and child processes stop
 * by themselves) and `race()` rejects at once, so a call that ignores the
 * signal cannot keep the run alive.
 */
export class RunDeadline {
  private readonly controller = new AbortController();
  private timer: NodeJS.Timeout | undefined;

  constructor(readonly limitMs: number) {
    this.timer = setTimeout(() => {
      this.controller.abort(new LimitReachedError(TIME_LIMIT_REASON));
    }, limitMs);
    // Never keep the process alive just for a run that already ended.
    this.timer.unref();
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  get expired(): boolean {
    return this.controller.signal.aborted;
  }

  /** Throws `LimitReachedError` when the limit has already been reached. */
  ensureAlive(): void {
    if (this.expired) throw new LimitReachedError(TIME_LIMIT_REASON);
  }

  /** Resolves like `promise`, or rejects with `LimitReachedError` when the limit hits first. */
  race<T>(promise: Promise<T>): Promise<T> {
    if (this.expired) {
      // Keep the abandoned promise from becoming an unhandled rejection.
      promise.catch(() => undefined);
      return Promise.reject(new LimitReachedError(TIME_LIMIT_REASON));
    }
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => reject(new LimitReachedError(TIME_LIMIT_REASON));
      this.controller.signal.addEventListener('abort', onAbort, { once: true });
      promise.then(
        (value) => {
          this.controller.signal.removeEventListener('abort', onAbort);
          resolve(value);
        },
        (error: unknown) => {
          this.controller.signal.removeEventListener('abort', onAbort);
          reject(error);
        },
      );
    });
  }

  /** Stops the timer; call when the run ends. */
  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
  }
}

/** The deadline as the loop sees it. */
export type DeadlineGuard = Pick<RunDeadline, 'race' | 'ensureAlive'>;
