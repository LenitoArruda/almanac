import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

/** Seconds with one decimal under a minute, then m:ss. */
export function formatElapsed(ms: number): string {
  const total = Math.max(0, ms);
  if (total < 60_000) return `${(total / 1000).toFixed(1)}s`;
  const seconds = Math.floor(total / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * A small live counter of the time since it was shown. Mount it while the
 * agent is thinking and unmount it when the answer arrives.
 */
export function ElapsedTimer({ className }: { className?: string }) {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const startedAt = Date.now();
    const timer = setInterval(() => setElapsed(Date.now() - startedAt), 100);
    return () => clearInterval(timer);
  }, []);

  return (
    <span
      className={cn("font-mono text-xs text-muted tabular-nums", className)}
      aria-label="Time elapsed"
    >
      {formatElapsed(elapsed)}
    </span>
  );
}
