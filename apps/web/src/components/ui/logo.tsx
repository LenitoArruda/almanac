import { cn } from "@/lib/utils";

/** Almanac mark: a four-point guiding star with a small satellite, on the accent color. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden="true"
      className={cn("size-7 shrink-0", className)}
    >
      <rect width="32" height="32" rx="8" className="fill-accent" />
      <path
        d="M16 5.5c.9 5.6 3.4 8.1 9 9-5.6.9-8.1 3.4-9 9-.9-5.6-3.4-8.1-9-9 5.6-.9 8.1-3.4 9-9Z"
        className="fill-paper"
      />
      <circle cx="24.5" cy="7.5" r="2" className="fill-paper" />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="font-display text-xl leading-none">Almanac</span>
    </span>
  );
}
