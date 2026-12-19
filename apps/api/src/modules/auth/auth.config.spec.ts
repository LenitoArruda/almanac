import { describe, expect, it } from 'vitest';
import { readAuthConfig } from './auth.config.js';

describe('readAuthConfig', () => {
  it('uses the proposed defaults (spec 016, section 4)', () => {
    const config = readAuthConfig({});
    expect(config.sessionTtlMs).toBe(8 * 3_600_000);
    expect(config.loginMaxFailures).toBe(5);
    expect(config.loginWindowMs).toBe(15 * 60_000);
    expect(config.loginLockMs).toBe(15 * 60_000);
    expect(config.signupMaxPerWindow).toBe(10);
    expect(config.cookieSameSite).toBe('lax');
    expect(config.cookieSecure).toBe(false);
    expect(config.webOrigin).toBeNull();
  });

  it('falls back to the safe default for invalid values', () => {
    const config = readAuthConfig({
      AUTH_SESSION_TTL_HOURS: '0',
      AUTH_LOGIN_MAX_FAILURES: '-3',
      AUTH_LOGIN_LOCK_MINUTES: 'abc',
      AUTH_SIGNUP_MAX_PER_HOUR: '1.5',
    });
    expect(config.sessionTtlMs).toBe(8 * 3_600_000);
    expect(config.loginMaxFailures).toBe(5);
    expect(config.loginLockMs).toBe(15 * 60_000);
    expect(config.signupMaxPerWindow).toBe(10);
  });

  it('requires Secure for SameSite=None and in production, and trims the web origin', () => {
    expect(readAuthConfig({ COOKIE_SAMESITE: 'none' }).cookieSecure).toBe(true);
    expect(readAuthConfig({ NODE_ENV: 'production' }).cookieSecure).toBe(true);
    expect(
      readAuthConfig({ WEB_ORIGIN: ' http://localhost:5173/ ' }).webOrigin,
    ).toBe('http://localhost:5173');
  });
});
