import { Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ErrorState } from "@/components/layout/states";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiKeys, useRevokeApiKey } from "@/hooks/api-keys";
import type { ApiKey } from "@/lib/api/types";
import { apiKeyErrorMessage } from "@/lib/api-keys";
import { formatDateTime } from "@/lib/format";

function RevokeDialog({ apiKey }: { apiKey: ApiKey }) {
  const [open, setOpen] = useState(false);
  const mutation = useRevokeApiKey();

  function confirm() {
    if (mutation.isPending) return;
    mutation.mutate(apiKey.id, {
      onSuccess: () => {
        toast.success("API key revoked");
        setOpen(false);
      },
      onError: (failure) =>
        toast.error(`Could not revoke the key. ${apiKeyErrorMessage(failure)}`),
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (mutation.isPending ? undefined : setOpen(next))}
    >
      <DialogTrigger asChild>
        <Button
          variant="secondary"
          className="min-h-8 px-2.5 text-accent"
          aria-label={`Revoke ${apiKey.name}`}
        >
          <Trash2 aria-hidden="true" className="size-4" />
          Revoke
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle className="pr-8 font-display text-2xl break-words">
          Revoke “{apiKey.name}”?
        </DialogTitle>
        <DialogDescription className="mt-2 text-muted">
          Anything using this key, such as an MCP client, stops working
          immediately. This cannot be undone.
        </DialogDescription>
        <div className="mt-6 flex justify-end gap-2">
          <DialogClose asChild>
            <Button variant="secondary" disabled={mutation.isPending}>
              Cancel
            </Button>
          </DialogClose>
          <Button
            variant="destructive"
            onClick={confirm}
            disabled={mutation.isPending}
          >
            {mutation.isPending ? "Revoking…" : "Revoke key"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const STATUS_LABEL = {
  active: "Active",
  revoked: "Revoked",
  expired: "Expired",
} as const;

export function ApiKeyList() {
  const { data, isPending, isError, error, refetch } = useApiKeys();

  if (isPending) {
    return (
      <div role="status" aria-label="Loading API keys" className="space-y-4">
        {[0, 1].map((n) => (
          <div key={n} className="space-y-2 border-t border-line pt-4">
            <Skeleton className="h-6 w-1/3" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <ErrorState
        title="API keys could not be loaded"
        message={apiKeyErrorMessage(error)}
        onRetry={() => void refetch()}
      />
    );
  }

  if (data.length === 0) {
    return (
      <section className="space-y-2 border-y border-line py-8">
        <h3 className="text-xl">No API keys yet</h3>
        <p className="max-w-prose text-muted">
          Create a key above to let an MCP client or a script use your account.
          It is sent as <code>Authorization: Bearer &lt;key&gt;</code>.
        </p>
      </section>
    );
  }

  return (
    <ul className="border-b border-line">
      {data.map((apiKey) => (
        <li
          key={apiKey.id}
          className="flex flex-wrap items-start justify-between gap-3 border-t border-line py-4"
        >
          <div className="min-w-0 space-y-1">
            <p className="font-display text-xl break-words">
              {apiKey.name}{" "}
              <span className="font-sans text-sm text-muted">
                · {STATUS_LABEL[apiKey.status]}
              </span>
            </p>
            <p className="font-mono text-sm text-muted">{apiKey.hint}</p>
            <p className="text-sm text-muted">
              Created {formatDateTime(apiKey.createdAt)} · Last used{" "}
              {apiKey.lastUsedAt ? formatDateTime(apiKey.lastUsedAt) : "never"}{" "}
              ·{" "}
              {apiKey.expiresAt
                ? `Expires ${formatDateTime(apiKey.expiresAt)}`
                : "No expiration"}
              {apiKey.revokedAt
                ? ` · Revoked ${formatDateTime(apiKey.revokedAt)}`
                : ""}
            </p>
          </div>
          {apiKey.status === "revoked" ? null : (
            <RevokeDialog apiKey={apiKey} />
          )}
        </li>
      ))}
    </ul>
  );
}
