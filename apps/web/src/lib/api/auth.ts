import { apiRequest } from "./client";
import type { AuthUser } from "./types";

export type Credentials = { email: string; password: string };

// A 401 from these calls is an expected answer (no session, wrong credentials),
// not a session that ended while the console was in use.
const AUTH_CALL = { expireSessionOn401: false } as const;

/** The signed-in account, or a 401 `ApiError` when there is no valid session. */
export const getSession = () =>
  apiRequest<AuthUser>("GET", "/auth/me", undefined, AUTH_CALL);

/** Creates the account. It does not sign the user in. */
export const signup = (credentials: Credentials) =>
  apiRequest<AuthUser>("POST", "/auth/signup", credentials, AUTH_CALL);

export const login = (credentials: Credentials) =>
  apiRequest<AuthUser>("POST", "/auth/login", credentials, AUTH_CALL);

export const logout = () =>
  apiRequest<void>("POST", "/auth/logout", undefined, AUTH_CALL);
