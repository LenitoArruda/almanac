import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Outlet } from "react-router";
import { toast } from "sonner";
import {
  AuthContext,
  type AuthContextValue,
  type AuthStatus,
  type EndReason,
} from "@/components/auth/auth-context";
import { getSession, logout } from "@/lib/api/auth";
import { ApiError, setUnauthorizedHandler } from "@/lib/api/client";
import type { AuthUser } from "@/lib/api/types";

type State = {
  status: AuthStatus;
  user: AuthUser | null;
  endReason: EndReason | null;
};

const LOADING: State = { status: "loading", user: null, endReason: null };

/**
 * Holds the session in memory only (never in storage): the credential itself is
 * an HttpOnly cookie the browser manages. Rendered as a layout route so it can
 * live inside the router. `initialUser` skips the first probe (tests).
 */
export function AuthProvider({ initialUser }: { initialUser?: AuthUser }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<State>(() =>
    initialUser
      ? { status: "authenticated", user: initialUser, endReason: null }
      : LOADING,
  );
  // Read by the 401 handler, which must not depend on render timing.
  const authenticatedRef = useRef(state.status === "authenticated");

  const dropAccountData = useCallback(() => {
    void queryClient.cancelQueries();
    queryClient.clear();
    toast.dismiss();
  }, [queryClient]);

  const endSession = useCallback(
    (reason: EndReason) => {
      authenticatedRef.current = false;
      setState({ status: "unauthenticated", user: null, endReason: reason });
      dropAccountData();
    },
    [dropAccountData],
  );

  // First load: ask the API who we are. A 401 here is normal, not an expiry.
  useEffect(() => {
    if (state.status !== "loading") return;
    let cancelled = false;
    getSession().then(
      (user) => {
        if (cancelled) return;
        authenticatedRef.current = true;
        setState({ status: "authenticated", user, endReason: null });
      },
      (error: unknown) => {
        if (cancelled) return;
        setState(
          error instanceof ApiError && error.status === 401
            ? { status: "unauthenticated", user: null, endReason: null }
            : { status: "error", user: null, endReason: null },
        );
      },
    );
    return () => {
      cancelled = true;
    };
  }, [state.status]);

  // Any other request answering 401 means the session ended mid-use.
  useEffect(
    () =>
      setUnauthorizedHandler(() => {
        if (authenticatedRef.current) endSession("expired");
      }),
    [endSession],
  );

  const startSession = useCallback(
    (user: AuthUser) => {
      // Nothing from a previous account may survive a new sign-in.
      dropAccountData();
      authenticatedRef.current = true;
      setState({ status: "authenticated", user, endReason: null });
    },
    [dropAccountData],
  );

  const signOut = useCallback(async () => {
    try {
      await logout();
    } catch (error) {
      // 401 means there was no session left to end: same outcome as success.
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    }
    endSession("signed-out");
  }, [endSession]);

  const retry = useCallback(() => setState(LOADING), []);

  const value = useMemo<AuthContextValue>(
    () => ({ ...state, startSession, signOut, retry }),
    [state, startSession, signOut, retry],
  );

  return (
    <AuthContext value={value}>
      <Outlet />
    </AuthContext>
  );
}
