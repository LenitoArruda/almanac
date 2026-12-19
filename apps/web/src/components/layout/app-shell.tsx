import {
  Activity,
  BookOpen,
  Bot,
  Box,
  Clock,
  KeyRound,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Webhook,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/auth-context";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Wordmark } from "@/components/ui/logo";
import { Skeleton } from "@/components/ui/skeleton";
import { useAgents } from "@/hooks/agents";
import { triggerKinds } from "@/lib/format";
import { cn } from "@/lib/utils";

function AgentIndex() {
  const { data, isPending, isError } = useAgents();

  return (
    <nav aria-label="Agents" className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg">Index</h2>
        <Button asChild variant="secondary" className="min-h-8 px-2.5">
          <Link to="/agents/new">
            <Plus aria-hidden="true" className="size-4" />
            New agent
          </Link>
        </Button>
      </div>
      {isPending ? (
        <div className="space-y-2" role="status" aria-label="Loading agents">
          <Skeleton className="h-5 w-4/5" />
          <Skeleton className="h-5 w-3/5" />
          <Skeleton className="h-5 w-2/3" />
        </div>
      ) : isError ? (
        <p className="text-sm text-muted">The index could not be loaded.</p>
      ) : data.length === 0 ? (
        <p className="text-sm text-muted">No agents yet.</p>
      ) : (
        <ul className="-mx-2 min-h-0 flex-1 overflow-y-auto">
          {data.map((agent) => {
            const kinds = triggerKinds(agent);
            return (
              <li key={agent.id}>
                <NavLink
                  to={`/agents/${agent.id}`}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-line/50",
                      isActive &&
                        "text-accent underline decoration-accent underline-offset-4",
                    )
                  }
                >
                  <span className="truncate">{agent.name}</span>
                  {kinds.length > 0 ? (
                    <span className="flex shrink-0 gap-1 text-muted">
                      {kinds.includes("webhook") ? (
                        <Webhook
                          aria-label="Webhook trigger"
                          role="img"
                          className="size-3.5"
                        />
                      ) : null}
                      {kinds.includes("cron") ? (
                        <Clock
                          aria-label="Schedule trigger"
                          role="img"
                          className="size-3.5"
                        />
                      ) : null}
                    </span>
                  ) : null}
                </NavLink>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}

function MainNav() {
  const items = [
    { to: "/agents", label: "Agents", icon: Bot },
    { to: "/chat", label: "Chat", icon: MessageSquare },
    { to: "/live", label: "Live agents", icon: Activity },
    { to: "/office", label: "3D office", icon: Box },
    { to: "/rag", label: "RAG", icon: BookOpen },
    { to: "/api-keys", label: "API keys", icon: KeyRound },
  ];
  return (
    <nav aria-label="Main">
      <ul className="-mx-2 space-y-0.5">
        {items.map(({ to, label, icon: Icon }) => (
          <li key={to}>
            <NavLink
              to={to}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-line/50",
                  isActive &&
                    "text-accent underline decoration-accent underline-offset-4",
                )
              }
            >
              <Icon aria-hidden="true" className="size-4" />
              {label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Ends the session on the API, then the auth provider drops all in-memory account data. */
function useSignOut() {
  const { signOut } = useAuth();
  const [pending, setPending] = useState(false);

  async function run() {
    if (pending) return;
    setPending(true);
    try {
      await signOut();
    } catch {
      // The session is still valid on the API, so stay signed in and say so.
      toast.error("Could not sign out. Try again.");
      setPending(false);
    }
  }
  return { pending, run };
}

function AccountBlock() {
  const { user } = useAuth();
  const { pending, run } = useSignOut();

  return (
    <div className="space-y-2 border-t border-line pt-4">
      <p className="text-xs text-muted">Signed in as</p>
      <p className="truncate text-sm" title={user?.email}>
        {user?.email}
      </p>
      <Button
        variant="secondary"
        className="min-h-8 w-full px-2.5"
        disabled={pending}
        onClick={() => void run()}
      >
        <LogOut aria-hidden="true" className="size-4" />
        Sign out
      </Button>
    </div>
  );
}

/** Quick access on small screens, where the account block lives inside the menu drawer. */
function HeaderSignOut() {
  const { pending, run } = useSignOut();
  return (
    <Button
      variant="secondary"
      size="icon"
      aria-label="Sign out"
      disabled={pending}
      onClick={() => void run()}
    >
      <LogOut aria-hidden="true" className="size-4" />
    </Button>
  );
}

function Brand() {
  return (
    <Link to="/agents" aria-label="Almanac home">
      <Wordmark />
    </Link>
  );
}

export function AppShell() {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const location = useLocation();

  useEffect(() => {
    // Close the mobile drawer after navigating.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to a route change
    setDrawerOpen(false);
  }, [location.pathname]);

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[18rem_1fr]">
      <aside className="hidden border-r border-line lg:flex lg:h-dvh lg:flex-col lg:gap-6 lg:p-5 lg:sticky lg:top-0">
        <div className="flex items-center justify-between">
          <Brand />
          <ThemeToggle />
        </div>
        <MainNav />
        <AgentIndex />
        <AccountBlock />
      </aside>

      <header className="flex items-center justify-between border-b border-line px-4 py-3 lg:hidden">
        <Brand />
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <HeaderSignOut />
          <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
            <DialogTrigger asChild>
              <Button variant="secondary" size="icon" aria-label="Open menu">
                <Menu aria-hidden="true" className="size-4" />
              </Button>
            </DialogTrigger>
            <DialogContent placement="side" aria-describedby={undefined}>
              <DialogTitle className="mb-4">
                <Wordmark />
              </DialogTitle>
              <DialogDescription className="sr-only">
                Browse the app and your agents
              </DialogDescription>
              <div className="flex min-h-0 flex-1 flex-col gap-6">
                <MainNav />
                <AgentIndex />
                <AccountBlock />
              </div>
            </DialogContent>
          </Dialog>
        </div>
      </header>

      <main id="main" className="min-w-0 px-4 py-8 sm:px-8 lg:px-12 lg:py-12">
        <div className="mx-auto max-w-4xl">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
