import { z } from "zod";

/** Password policy shown in the UI (the API is the source of truth). */
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

const email = z
  .string()
  .trim()
  .min(1, "Enter your email.")
  .pipe(z.email("Enter a valid email address."));

export const loginSchema = z.object({
  email,
  // Login never reveals the password policy: it only needs something to send.
  password: z.string().min(1, "Enter your password."),
});

export const signupSchema = z.object({
  email,
  password: z
    .string()
    .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`)
    .max(PASSWORD_MAX, `Use at most ${PASSWORD_MAX} characters.`),
});

export type CredentialsValues = z.infer<typeof loginSchema>;

export const DEFAULT_LANDING = "/agents";
export const SESSION_EXPIRED_NOTICE = "Your session expired. Sign in again.";
export const SIGNUP_DONE_NOTICE = "Account created. Sign in to continue.";

/** Where the user wanted to go before being sent to the login page (router state only). */
export type FromLocation = { pathname: string; search: string; hash: string };

export type AuthRouteState = {
  from?: FromLocation;
  expired?: boolean;
  registered?: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** An in-app path is a single-slash absolute path that is not an auth page itself. */
function isSafeTarget(pathname: unknown): pathname is string {
  return (
    typeof pathname === "string" &&
    pathname.startsWith("/") &&
    !pathname.startsWith("//") &&
    !/^\/(login|signup)\/?$/.test(pathname)
  );
}

/** Reads router state defensively: it can be anything (or nothing). */
export function readAuthState(state: unknown): AuthRouteState {
  if (!isRecord(state)) return {};
  const result: AuthRouteState = {};
  const from = state.from;
  if (isRecord(from) && isSafeTarget(from.pathname)) {
    result.from = {
      pathname: from.pathname,
      search: typeof from.search === "string" ? from.search : "",
      hash: typeof from.hash === "string" ? from.hash : "",
    };
  }
  if (state.expired === true) result.expired = true;
  if (state.registered === true) result.registered = true;
  return result;
}

export function landingPath(from: FromLocation | undefined): string {
  return from ? `${from.pathname}${from.search}${from.hash}` : DEFAULT_LANDING;
}
