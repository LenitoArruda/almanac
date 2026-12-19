import type { Agent } from "@/lib/api/types";

/** What the slash popup needs of an agent (spec 041). */
export type SlashAgent = Pick<Agent, "id" | "name" | "description">;

/** Lowercase, no accents, single spaces: how names and the typed filter are compared. */
export function normalizeForSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Only active agents are commands; they keep the order of the console. */
export function toSlashAgents(agents: readonly Agent[]): SlashAgent[] {
  return agents
    .filter((agent) => agent.status === "active")
    .map(({ id, name, description }) => ({ id, name, description }));
}

/**
 * The text after the leading `/` while the user is still picking a command, or
 * `null` when the draft is not a command being typed. A `/` anywhere else (in
 * the middle of a sentence, a path) never opens the popup (spec 041, CA13).
 */
export function slashQuery(draft: string): string | null {
  if (!draft.startsWith("/") || draft.includes("\n")) return null;
  return draft.slice(1);
}

export function filterAgents(
  agents: readonly SlashAgent[],
  query: string,
): SlashAgent[] {
  const needle = normalizeForSearch(query);
  if (!needle) return [...agents];
  return agents.filter((agent) =>
    normalizeForSearch(agent.name).includes(needle),
  );
}

/** What the field holds after a command is picked. */
export function commandText(agent: Pick<SlashAgent, "name">): string {
  return `/${agent.name} `;
}

/**
 * The prompt after the command, or `null` when the draft no longer carries the
 * chosen agent's command (the user edited it: the choice is undone, CA10).
 */
export function promptAfterCommand(
  draft: string,
  agent: Pick<SlashAgent, "name"> | null,
): string | null {
  if (!agent) return null;
  const command = `/${agent.name}`;
  if (draft === command) return "";
  if (draft.startsWith(`${command} `) || draft.startsWith(`${command}\n`))
    return draft.slice(command.length).trim();
  return null;
}
