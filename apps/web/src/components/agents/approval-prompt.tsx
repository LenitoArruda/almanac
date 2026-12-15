import { Check, X } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { ElapsedTimer } from "@/components/ui/elapsed-timer";
import { FieldError, Label, Textarea } from "@/components/ui/field";
import { Markdown } from "@/components/ui/markdown";
import { useApproveRun, useRejectRun } from "@/hooks/agents";
import { ApiError } from "@/lib/api/client";
import { describeGuardrailError } from "@/lib/guardrails";

const MAX_REASON = 500;

function decisionError(error: unknown, action: "approve" | "reject"): string {
  if (error instanceof ApiError) {
    if (error.status === 409)
      return action === "approve"
        ? "This run can no longer be approved. It was already decided, or the agent is not active."
        : "This run was already decided.";
    if (error.status === 404) return "This run no longer exists.";
    const blocked = describeGuardrailError(error);
    if (blocked) return blocked;
    if (error.status === 502)
      return "The agent run failed. Check the model settings and the API provider key.";
    return error.message;
  }
  return "Unexpected error.";
}

/**
 * The plan of a run that waits for approval, with Approve and Reject (spec 015).
 * Nothing runs until the user approves.
 */
export function ApprovalPrompt({
  agentId,
  runId,
  plan,
  onApproved,
  onRejected,
}: {
  agentId: string;
  runId: string;
  plan: string;
  /** Called with the answer once the approved run has executed. */
  onApproved?: (output: string) => void;
  onRejected?: () => void;
}) {
  const approve = useApproveRun(agentId);
  const reject = useRejectRun(agentId);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const fieldId = useId();
  const busy = approve.isPending || reject.isPending;
  const tooLong = reason.length > MAX_REASON;

  function submitApprove() {
    if (busy) return;
    approve.mutate(runId, { onSuccess: (data) => onApproved?.(data.output) });
  }

  function submitReject() {
    if (busy || tooLong) return;
    reject.mutate(
      { runId, reason: reason.trim() || undefined },
      { onSuccess: () => onRejected?.() },
    );
  }

  return (
    <div
      className="space-y-3 rounded-md border border-line bg-paper/40 p-3"
      aria-label="Approval required"
    >
      <p className="font-mono text-[0.6875rem] tracking-wide text-muted">
        PLAN · AWAITING YOUR APPROVAL
      </p>
      <div
        tabIndex={0}
        className="max-h-96 overflow-auto rounded-md border border-line bg-surface p-3 text-sm"
      >
        <Markdown>{plan}</Markdown>
      </div>
      <p className="text-xs text-muted">
        Nothing has been executed. Approving runs the agent; rejecting ends this
        run without executing anything.
      </p>

      {rejecting ? (
        <div className="space-y-1.5">
          <Label htmlFor={fieldId}>Reason (optional)</Label>
          <Textarea
            id={fieldId}
            rows={2}
            value={reason}
            aria-invalid={tooLong ? true : undefined}
            onChange={(event) => setReason(event.target.value)}
          />
          <FieldError id={`${fieldId}-error`}>
            {tooLong
              ? `The reason must be at most ${MAX_REASON} characters.`
              : undefined}
          </FieldError>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" onClick={submitApprove} disabled={busy}>
          <Check aria-hidden="true" className="size-4" />
          {approve.isPending ? "Running…" : "Approve"}
        </Button>
        {approve.isPending ? <ElapsedTimer /> : null}
        {rejecting ? (
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={submitReject}
              disabled={busy || tooLong}
            >
              <X aria-hidden="true" className="size-4" />
              {reject.isPending ? "Rejecting…" : "Confirm reject"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setRejecting(false)}
              disabled={busy}
            >
              Cancel
            </Button>
          </>
        ) : (
          <Button
            type="button"
            variant="secondary"
            onClick={() => setRejecting(true)}
            disabled={busy}
          >
            <X aria-hidden="true" className="size-4" />
            Reject
          </Button>
        )}
      </div>

      <div role="status" aria-live="polite">
        {approve.isError ? (
          <p className="text-accent">
            {decisionError(approve.error, "approve")}
          </p>
        ) : null}
        {reject.isError ? (
          <p className="text-accent">{decisionError(reject.error, "reject")}</p>
        ) : null}
      </div>
    </div>
  );
}
