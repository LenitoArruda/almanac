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
import { useDeleteRagDocument, useRagDocuments } from "@/hooks/rag";
import type { RagDocument } from "@/lib/api/types";
import { formatBytes, formatDateTime } from "@/lib/format";
import { ragErrorMessage } from "@/lib/rag";

function RemoveDocumentDialog({ document }: { document: RagDocument }) {
  const [open, setOpen] = useState(false);
  const mutation = useDeleteRagDocument();

  function confirm() {
    if (mutation.isPending) return;
    mutation.mutate(document.id, {
      onSuccess: () => {
        toast.success("Document removed");
        setOpen(false);
      },
      onError: (failure) =>
        toast.error(`Could not remove document. ${ragErrorMessage(failure)}`),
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
          aria-label={`Remove ${document.name}`}
        >
          <Trash2 aria-hidden="true" className="size-4" />
          Remove
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogTitle className="pr-8 font-display text-2xl break-words">
          Remove “{document.name}”?
        </DialogTitle>
        <DialogDescription className="mt-2 text-muted">
          This deletes the document and all of its chunks from the vector
          database. This cannot be undone.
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
            {mutation.isPending ? "Removing…" : "Remove document"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function DocumentList() {
  const { data, isPending, isError, error, refetch } = useRagDocuments();

  if (isPending) {
    return (
      <div role="status" aria-label="Loading documents" className="space-y-4">
        {[0, 1, 2].map((n) => (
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
        title="Documents could not be loaded"
        message={ragErrorMessage(error)}
        onRetry={() => void refetch()}
      />
    );
  }

  if (data.length === 0) {
    return (
      <section className="space-y-2 border-y border-line py-8">
        <h3 className="text-xl">No documents yet</h3>
        <p className="max-w-prose text-muted">
          Write a text or upload .md, .txt, .pdf, .doc or .docx files above to
          add knowledge. They will show up here.
        </p>
      </section>
    );
  }

  return (
    <ul className="border-b border-line">
      {data.map((document) => (
        <li
          key={document.id}
          className="flex flex-wrap items-start justify-between gap-3 border-t border-line py-4"
        >
          <div className="min-w-0 space-y-1">
            <p className="font-display text-xl break-words">{document.name}</p>
            <p className="text-sm text-muted">
              {document.source === "text"
                ? "Text"
                : `File · ${document.type.toUpperCase()}`}{" "}
              · {formatBytes(document.sizeBytes)} · {document.chunks}{" "}
              {document.chunks === 1 ? "chunk" : "chunks"} ·{" "}
              {formatDateTime(document.createdAt)}
            </p>
          </div>
          <RemoveDocumentDialog document={document} />
        </li>
      ))}
    </ul>
  );
}
