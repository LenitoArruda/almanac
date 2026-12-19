import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ConnectionStatus } from "@/lib/telemetry-socket";

const LABEL: Record<ConnectionStatus, string> = {
  connecting: "Connecting",
  connected: "Connected",
  reconnecting: "Reconnecting",
  disconnected: "Disconnected",
};
const TONE: Record<ConnectionStatus, BadgeTone> = {
  connecting: "neutral",
  connected: "ok",
  reconnecting: "warn",
  disconnected: "fail",
};

export function ConnectionIndicator({
  status,
  onRetry,
}: {
  status: ConnectionStatus;
  onRetry: () => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Badge tone={TONE[status]} role="status" aria-label="Connection">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
        {LABEL[status]}
      </Badge>
      {status === "disconnected" ? (
        <Button
          variant="secondary"
          className="min-h-7 px-2.5"
          onClick={onRetry}
        >
          Retry now
        </Button>
      ) : null}
    </div>
  );
}
