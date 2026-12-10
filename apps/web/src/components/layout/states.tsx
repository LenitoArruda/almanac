import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export function ErrorState({
  title = "Something went wrong",
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="space-y-3 border-y border-line py-8">
      <h2 className="text-xl">{title}</h2>
      <p className="text-muted">{message}</p>
      {onRetry ? (
        <Button variant="secondary" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function NotFoundState({
  title = "Agent not found",
}: {
  title?: string;
}) {
  return (
    <div className="space-y-3 border-y border-line py-8">
      <h1 className="text-2xl">{title}</h1>
      <p className="text-muted">
        It may have been deleted, or the address is wrong.
      </p>
      <Button asChild variant="secondary">
        <Link to="/agents">Back to agents</Link>
      </Button>
    </div>
  );
}

export function PageSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-4">
      <Skeleton className="h-9 w-1/2" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}
