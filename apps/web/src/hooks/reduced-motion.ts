import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

const subscribe = (notify: () => void) => {
  const media = window.matchMedia?.(QUERY);
  media?.addEventListener("change", notify);
  return () => media?.removeEventListener("change", notify);
};
const read = () => window.matchMedia?.(QUERY).matches ?? false;

/** Whether the person asked the system for less motion, live (spec 028, CA7). */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, read, () => false);
}
