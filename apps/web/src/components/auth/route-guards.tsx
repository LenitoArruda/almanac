import { Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "@/components/auth/auth-context";
import { ErrorState } from "@/components/layout/states";
import { Skeleton } from "@/components/ui/skeleton";
import { landingPath, readAuthState, type AuthRouteState } from "@/lib/auth";

/** Neutral screen while the first session probe runs: no flash of the login page. */
function SessionLoading() {
  return (
    <div
      role="status"
      aria-label="Checking your session"
      className="mx-auto w-full max-w-sm space-y-4 px-4 py-24"
    >
      <Skeleton className="h-8 w-1/2" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

function SessionError({ onRetry }: { onRetry: () => void }) {
  return (
    <main id="main" className="mx-auto w-full max-w-xl px-4 py-16">
      <ErrorState
        title="Could not check your session"
        message="Could not reach the API. Check that it is running and try again."
        onRetry={onRetry}
      />
    </main>
  );
}

/** Everything in the console: signed-out visitors are sent to /login. */
export function RequireAuth() {
  const { status, endReason, retry } = useAuth();
  const location = useLocation();

  if (status === "loading") return <SessionLoading />;
  if (status === "error") return <SessionError onRetry={retry} />;
  if (status === "unauthenticated") {
    // The remembered path lives in router state only, never in storage.
    const state: AuthRouteState | null =
      endReason === "signed-out"
        ? null
        : {
            from: {
              pathname: location.pathname,
              search: location.search,
              hash: location.hash,
            },
            expired: endReason === "expired" || undefined,
          };
    return <Navigate to="/login" replace state={state} />;
  }
  return <Outlet />;
}

/** /login and /signup: a signed-in user goes back to where they were headed. */
export function GuestOnly() {
  const { status, retry } = useAuth();
  const location = useLocation();

  if (status === "loading") return <SessionLoading />;
  if (status === "error") return <SessionError onRetry={retry} />;
  if (status === "authenticated") {
    return (
      <Navigate to={landingPath(readAuthState(location.state).from)} replace />
    );
  }
  return <Outlet />;
}
