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
