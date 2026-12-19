export type AuthConfig = {
  sessionTtlMs: number;
  loginMaxFailures: number;
  loginWindowMs: number;
  loginLockMs: number;
  signupMaxPerWindow: number;
  signupWindowMs: number;
  cookieSameSite: 'lax' | 'strict' | 'none';
  cookieSecure: boolean;
  webOrigin: string | null;
  /** API keys (spec 025). */
  apiKeysMaxActive: number;
  apiKeyFailuresPerMinute: number;
};

function positiveInt(raw: string | undefined, fallback: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Values come from the environment; anything invalid falls back to the safe default. */
export function readAuthConfig(
  env: NodeJS.ProcessEnv = process.env,
): AuthConfig {
  const sameSite = env.COOKIE_SAMESITE?.trim().toLowerCase();
  const cookieSameSite =
    sameSite === 'none' || sameSite === 'strict' ? sameSite : 'lax';
  return {
    sessionTtlMs: positiveInt(env.AUTH_SESSION_TTL_HOURS, 8) * HOUR,
    loginMaxFailures: positiveInt(env.AUTH_LOGIN_MAX_FAILURES, 5),
    loginWindowMs: positiveInt(env.AUTH_LOGIN_WINDOW_MINUTES, 15) * MINUTE,
    loginLockMs: positiveInt(env.AUTH_LOGIN_LOCK_MINUTES, 15) * MINUTE,
    signupMaxPerWindow: positiveInt(env.AUTH_SIGNUP_MAX_PER_HOUR, 10),
    signupWindowMs: HOUR,
    cookieSameSite,
    // SameSite=None is only accepted by browsers together with Secure.
    cookieSecure: env.NODE_ENV === 'production' || cookieSameSite === 'none',
    webOrigin: env.WEB_ORIGIN?.trim().replace(/\/+$/, '') || null,
    apiKeysMaxActive: positiveInt(env.AUTH_API_KEYS_MAX_ACTIVE, 20),
    apiKeyFailuresPerMinute: positiveInt(
      env.AUTH_API_KEY_FAILURES_PER_MINUTE,
      20,
    ),
  };
}

export const AUTH_CONFIG = Symbol('AUTH_CONFIG');
