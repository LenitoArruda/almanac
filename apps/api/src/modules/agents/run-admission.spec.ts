import { afterEach, describe, expect, it, vi } from 'vitest';
import { RunAdmission, RunLimitError, accountKeyOf } from './run-admission.js';

function setup(env: NodeJS.ProcessEnv = {}) {
  let now = 1_000_000;
  const admission = new RunAdmission({ env, now: () => now });
  return { admission, advance: (ms: number) => (now += ms) };
}

describe('RunAdmission (CA5)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('reads the process environment when no options are given', () => {
    vi.stubEnv('RUN_MAX_CONCURRENT', '1');
    const admission = new RunAdmission();
    admission.acquire('a');
    expect(() => admission.acquire('a')).toThrowError(RunLimitError);
  });

  it('refuses the 6th simultaneous run of an account and frees the slot on release', () => {
    const { admission } = setup();
    const leases = Array.from({ length: 5 }, () => admission.acquire('a'));
    expect(() => admission.acquire('a')).toThrowError(RunLimitError);
    try {
      admission.acquire('a');
    } catch (error) {
      expect((error as RunLimitError).limit).toBe('concurrent_runs');
    }
    leases[0]?.release();
    expect(() => admission.acquire('a')).not.toThrow();
  });

  it('release is idempotent and never frees more than one slot', () => {
    const { admission } = setup({ RUN_MAX_CONCURRENT: '1' });
    const lease = admission.acquire('a');
    lease.release();
    lease.release();
    admission.acquire('a');
    expect(() => admission.acquire('a')).toThrowError(RunLimitError);
  });

  it('keeps accounts apart', () => {
    const { admission } = setup({ RUN_MAX_CONCURRENT: '1' });
    admission.acquire('a');
    expect(() => admission.acquire('b')).not.toThrow();
  });

  it('refuses the 31st run started in a minute and accepts again in the next one', () => {
    const { admission, advance } = setup();
    for (let i = 0; i < 30; i += 1) admission.acquire('a').release();
    try {
      admission.acquire('a');
      throw new Error('should have been refused');
    } catch (error) {
      expect((error as RunLimitError).limit).toBe('runs_per_minute');
    }
    // The refused attempt did not hold a slot.
    advance(60_000);
    expect(() => admission.acquire('a')).not.toThrow();
  });

  it('does not count a start for an approved plan, only the simultaneity', () => {
    const { admission } = setup({
      RUN_MAX_PER_MINUTE: '1',
      RUN_MAX_CONCURRENT: '2',
    });
    admission.acquire('a').release();
    expect(() => admission.acquire('a')).toThrowError(RunLimitError);
    const resumed = admission.acquire('a', { countStart: false });
    const second = admission.acquire('a', { countStart: false });
    expect(() => admission.acquire('a', { countStart: false })).toThrowError(
      RunLimitError,
    );
    resumed.release();
    second.release();
  });

  it('limits webhook calls per agent per minute', () => {
    const { admission, advance } = setup();
    for (let i = 0; i < 10; i += 1) admission.checkWebhook('agent-1');
    expect(() => admission.checkWebhook('agent-1')).toThrowError(RunLimitError);
    expect(() => admission.checkWebhook('agent-2')).not.toThrow();
    advance(60_000);
    expect(() => admission.checkWebhook('agent-1')).not.toThrow();
  });

  it('uses safe defaults for invalid configuration', () => {
    const { admission } = setup({
      RUN_MAX_CONCURRENT: '0',
      RUN_MAX_PER_MINUTE: '-3',
    });
    for (let i = 0; i < 5; i += 1) admission.acquire('a');
    expect(() => admission.acquire('a')).toThrowError(RunLimitError);
  });

  it('keys legacy agents under one account', () => {
    expect(accountKeyOf({ ownerId: null })).toBe('legacy');
    expect(accountKeyOf({ ownerId: 'x' })).toBe('x');
  });
});
