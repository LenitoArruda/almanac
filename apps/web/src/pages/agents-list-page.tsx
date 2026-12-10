import { Plus, SearchX } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Link } from "react-router";
import { StatusBadge } from "@/components/agents/status-badge";
import { TriggerBadges } from "@/components/agents/trigger-badges";
import { ErrorState } from "@/components/layout/states";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/skeleton";
import { useAgents } from "@/hooks/agents";
import type { Agent } from "@/lib/api/types";
import { formatDateTime, triggerKinds } from "@/lib/format";

type TriggerFilter = "all" | "webhook" | "cron" | "none";

function matchesFilter(agent: Agent, filter: TriggerFilter) {
  const kinds = triggerKinds(agent);
  if (filter === "all") return true;
  if (filter === "none") return kinds.length === 0;
  return kinds.includes(filter);
}

export function AgentsListPage() {
  const { data, isPending, isError, refetch, isFetching } = useAgents();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<TriggerFilter>("all");
  const searchId = useId();
  const filterId = useId();

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (data ?? []).filter(
      (agent) =>
        agent.name.toLowerCase().includes(needle) &&
        matchesFilter(agent, filter),
    );
  }, [data, query, filter]);

  const filtering = query.trim() !== "" || filter !== "all";
  const clearFilters = () => {
    setQuery("");
    setFilter("all");
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl">Agents</h1>
          <p className="mt-1 text-muted">Your private agents, newest first.</p>
        </div>
        <Button asChild variant="primary">
          <Link to="/agents/new">
            <Plus aria-hidden="true" className="size-4" />
            New agent
          </Link>
        </Button>
      </header>

      {isPending ? (
        <div role="status" aria-label="Loading agents" className="space-y-5">
          {[0, 1, 2, 3].map((n) => (
            <div key={n} className="space-y-2 border-t border-line pt-4">
              <Skeleton className="h-6 w-1/3" />
              <Skeleton className="h-4 w-2/3" />
            </div>
          ))}
        </div>
      ) : isError ? (
        <ErrorState
          title="Agents could not be loaded"
          message="Check that the API is running, then try again."
          onRetry={() => void refetch()}
        />
      ) : data.length === 0 ? (
        <section className="space-y-3 border-y border-line py-10">
          <h2 className="text-2xl">No agents yet</h2>
          <p className="max-w-prose text-muted">
            Agents hold the instructions you maintain and can start from a
            webhook or a schedule. Create the first one to begin.
          </p>
          <Button asChild variant="primary">
            <Link to="/agents/new">Create your first agent</Link>
          </Button>
        </section>
      ) : (
        <>
          <form
            role="search"
            aria-label="Filter agents"
            className="grid gap-4 sm:grid-cols-[1fr_14rem]"
            onSubmit={(event) => event.preventDefault()}
          >
            <div className="space-y-1.5">
              <Label htmlFor={searchId}>Search agents</Label>
              <Input
                id={searchId}
                type="search"
                value={query}
                placeholder="Search by name"
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor={filterId}>Trigger</Label>
              <select
                id={filterId}
                value={filter}
                onChange={(event) =>
                  setFilter(event.target.value as TriggerFilter)
                }
                className="block min-h-9 w-full rounded-md border border-line bg-surface px-3 text-sm"
              >
                <option value="all">All triggers</option>
                <option value="webhook">Webhook</option>
                <option value="cron">Schedule</option>
                <option value="none">No trigger</option>
              </select>
            </div>
          </form>

          <p className="sr-only" role="status">
            {visible.length} {visible.length === 1 ? "agent" : "agents"} shown
          </p>

          {visible.length === 0 ? (
            <section className="space-y-3 border-y border-line py-10">
              <h2 className="flex items-center gap-2 text-2xl">
                <SearchX aria-hidden="true" className="size-6 text-muted" />
                No matching agents
              </h2>
              <p className="text-muted">
                No agent matches the current search and trigger filter.
              </p>
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            </section>
          ) : (
            <ul className="border-b border-line">
              {visible.map((agent) => (
                <li key={agent.id} className="border-t border-line">
                  <Link
                    to={`/agents/${agent.id}`}
                    className="block space-y-1.5 py-4 hover:bg-line/30 sm:px-2"
                  >
                    <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <span className="font-display text-2xl break-words">
                        {agent.name}
                      </span>
                      <span className="text-sm text-muted">
                        Updated {formatDateTime(agent.updatedAt)}
                      </span>
                    </span>
                    <span className="block text-muted">
                      {agent.description ?? <em>No description</em>}
                    </span>
                    <span className="flex flex-wrap gap-1.5">
                      <StatusBadge status={agent.status} />
                      <TriggerBadges agent={agent} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {isFetching ? (
            <p className="sr-only" role="status">
              Refreshing agents
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
