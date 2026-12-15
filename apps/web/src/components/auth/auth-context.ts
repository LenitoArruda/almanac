import { createContext, useContext } from "react";
import type { AuthUser } from "@/lib/api/types";

/**
 * `loading`: first /auth/me probe in flight. `error`: the probe could not tell
 * (network/server) so we neither show the console nor pretend to be signed out.
 */
export type AuthStatus =
  "loading" | "error" | "authenticated" | "unauthenticated";

/** Why the session ended, so the login page can say so (or stay quiet). */
export type EndReason = "expired" | "signed-out";

export type AuthContextValue = {
  status: AuthStatus;
  user: AuthUser | null;
  endReason: EndReason | null;
  /** Starts the in-memory session after a successful login. */
  startSession: (user: AuthUser) => void;
  /** Ends the session on the API, then drops all in-memory account data. Rejects if the API could not be reached. */
  signOut: () => Promise<void>;
  /** Probes the session again after a failed first probe. */
  retry: () => void;
};

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>.");
  return value;
}
