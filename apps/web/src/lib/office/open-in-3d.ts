/**
 * Spec 033: "Open in 3D" preference and the one-shot hand-off of a prompt from the
 * agent page to the office. The preference lives in localStorage (this browser only).
 * The prompt travels through sessionStorage and is consumed once, never in the URL.
 */
const PREF_KEY = "almanac.office.openIn3d";
const HANDOFF_KEY = "almanac.office.handoff";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const local = (): StorageLike | null =>
  typeof localStorage === "undefined" ? null : localStorage;
const session = (): StorageLike | null =>
  typeof sessionStorage === "undefined" ? null : sessionStorage;

export function readOpenIn3d(storage: StorageLike | null = local()): boolean {
  try {
    return storage?.getItem(PREF_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeOpenIn3d(
  on: boolean,
  storage: StorageLike | null = local(),
): void {
  try {
    if (on) storage?.setItem(PREF_KEY, "1");
    else storage?.removeItem(PREF_KEY);
  } catch {
    // Private mode or a full quota: the choice just is not remembered.
  }
}

export type Handoff = { agentId: string; input: string };

/** Direct link to the office with an agent selected (the prompt is never part of it). */
export function officeLink(agentId: string): string {
  return `/office?agent=${encodeURIComponent(agentId)}`;
}

/** Keeps the prompt for the office to pick up after navigation. */
export function stashHandoff(
  handoff: Handoff,
  storage: StorageLike | null = session(),
): boolean {
  try {
    if (!storage) return false;
    storage.setItem(HANDOFF_KEY, JSON.stringify(handoff));
    return true;
  } catch {
    return false;
  }
}

/** Reads the hand-off for this agent without removing it (safe to call twice). */
export function peekHandoff(
  agentId: string | null,
  storage: StorageLike | null = session(),
): Handoff | null {
  if (!agentId) return null;
  try {
    const raw = storage?.getItem(HANDOFF_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    if (
      typeof value === "object" &&
      value !== null &&
      "agentId" in value &&
      "input" in value &&
      value.agentId === agentId &&
      typeof value.input === "string" &&
      value.input.trim()
    ) {
      return { agentId, input: value.input };
    }
    return null;
  } catch {
    return null;
  }
}

/** Removes the stored hand-off so a reload or history step cannot run it again. */
export function clearHandoff(storage: StorageLike | null = session()): void {
  try {
    storage?.removeItem(HANDOFF_KEY);
  } catch {
    // Nothing to clear.
  }
}
