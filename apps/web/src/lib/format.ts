import { getApiUrl } from "@/lib/env";
import type { Agent } from "@/lib/api/types";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const isUuid = (value: string) => UUID_PATTERN.test(value);

const dateFormatter = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

/** Absolute date with an explicit time-zone reference (the API stores UTC). */
export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return `${dateFormatter.format(date)} UTC`;
}

export function formatDuration(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export type TriggerKind = "webhook" | "cron" | "agent";

export function triggerKinds(agent: Pick<Agent, "trigger">): TriggerKind[] {
  const kinds: TriggerKind[] = [];
  if (agent.trigger?.webhook?.enabled) kinds.push("webhook");
  if (agent.trigger?.cron?.enabled) kinds.push("cron");
  if (agent.trigger?.agent?.enabled) kinds.push("agent");
  return kinds;
}

export const TRIGGER_LABEL: Record<TriggerKind, string> = {
  webhook: "Webhook",
  cron: "Schedule",
  agent: "Agent",
};

export function webhookUrl(token: string): string {
  return `${getApiUrl()}/webhooks/agents/${token}`;
}

/** Masked representation: the token never reaches the DOM until revealed. */
export function maskedWebhookUrl(): string {
  return `${getApiUrl()}/webhooks/agents/${"•".repeat(16)}`;
}

/**
 * Whether an agent answer expects a human reply: its last paragraph contains a
 * question mark (code blocks ignored). Wrongly showing the reply box is harmless;
 * missing a question would split one conversation in the history.
 */
export function needsReply(text: string): boolean {
  const withoutCode = text.replace(/```[\s\S]*?```/g, "").trim();
  const lastParagraph = withoutCode.split(/\n\s*\n/).at(-1) ?? "";
  return lastParagraph.includes("?");
}

/** New id for a conversation, used to group its runs in the history. */
export function newConversationId(): string {
  return globalThis.crypto.randomUUID();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
