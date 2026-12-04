// The events the inbound webhooks received lately (#547), for the MCP
// endpoint's webhook_events: each one's service, title and line, whether or
// not a channel relayed it. Kept as a book in alert-state.json
// (lib/alert-state.ts), so they outlast a restart; the newest
// MAX_WEBHOOK_EVENTS only.
import { loadAlertState, readBook, writeBook } from "./alert-state";
import type { WebhookNotification } from "./webhooks";

export type WebhookEvent = { at: number; service: string; title: string; body?: string };

export const MAX_WEBHOOK_EVENTS = 50;

const isEvent = (v: unknown): v is WebhookEvent => {
  const e = v as WebhookEvent | null;
  return !!e && typeof e === "object" && typeof e.at === "number" && typeof e.service === "string" && typeof e.title === "string";
};

let seq = 0;

export async function recordWebhookEvent(service: string, n: WebhookNotification, at = Date.now()): Promise<void> {
  await loadAlertState();
  const book = readBook("webhooks", isEvent);
  const body = n.body?.trim().slice(0, 300);
  book.set(`${at}-${seq++}`, { at, service, title: n.title.slice(0, 200), ...(body ? { body } : {}) });
  const newest = [...book].sort(([, a], [, b]) => b.at - a.at).slice(0, MAX_WEBHOOK_EVENTS);
  writeBook("webhooks", new Map(newest), { soon: true });
}

export async function recentWebhookEvents(limit = 20): Promise<WebhookEvent[]> {
  await loadAlertState();
  return [...readBook("webhooks", isEvent).values()].sort((a, b) => b.at - a.at).slice(0, limit);
}
