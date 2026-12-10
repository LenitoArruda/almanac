import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export type BadgeTone = "neutral" | "ok" | "fail" | "info" | "warn";

const TONES: Record<BadgeTone, string> = {
  neutral: "border-line bg-surface text-muted",
  ok: "border-transparent bg-tag-ok-bg text-tag-ok",
  fail: "border-transparent bg-tag-fail-bg text-tag-fail",
  info: "border-transparent bg-tag-info-bg text-tag-info",
  warn: "border-transparent bg-tag-warn-bg text-tag-warn",
};

export function Badge({
  className,
  tone = "neutral",
  ...props
}: ComponentProps<"span"> & { tone?: BadgeTone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-sm border px-1.5 py-0.5 text-xs leading-4 font-medium",
        TONES[tone],
        className,
      )}
      {...props}
    />
  );
}
