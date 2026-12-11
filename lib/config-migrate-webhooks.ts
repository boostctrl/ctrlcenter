// 3.7: an inbound webhook per integration (#801). Until now Sonarr, Radarr
// and Seerr each had one webhook, `settings.webhooks.sonarr` and the rest,
// so a second Sonarr posted as the first. Each integration of those types
// now keeps its own (`webhook:` on the integration), and the one already set
// up moves to the first integration of its type, token, switch and address
// and all, so the address pasted into Sonarr keeps working. One whose type
// has no integration yet stays where it is, and keeps working as before,
// until one is added: this step runs on every read, so it moves then.
//
// It moves only onto an integration that has no webhook of its own, and
// leaves the old entry at its defaults, so the token is never in two places
// (regenerating the integration's would otherwise leave the old one open).
//
// Pure and idempotent, on the raw object before zod parses it, like the
// other steps. It leaves the file at schema 3: a rollback still reads the
// file, though the old build doesn't know `webhook:` on an integration, so a
// moved webhook answers nothing there until it's set up again.
import { integrationSchema } from "./schema/integrations";
import { WEBHOOK_SERVICES } from "./schema/webhooks";

type MigrationResult = { value: unknown; changed: boolean };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function adoptLegacyWebhooks(raw: unknown): MigrationResult {
  if (!isRecord(raw) || !isRecord(raw.settings) || !isRecord(raw.settings.webhooks)) return { value: raw, changed: false };
  if (!Array.isArray(raw.integrations)) return { value: raw, changed: false };
  let webhooks = raw.settings.webhooks;
  let integrations = raw.integrations;
  let changed = false;
  for (const service of WEBHOOK_SERVICES) {
    const legacy = webhooks[service];
    // Nothing to move: no token, nothing posts to it.
    if (!isRecord(legacy) || typeof legacy.token !== "string" || legacy.token === "") continue;
    // The first integration of its type the read keeps: a row that won't
    // parse is dropped, and a repeated id keeps its first row.
    const seen = new Set<string>();
    const at = integrations.findIndex((row) => {
      const parsed = integrationSchema.safeParse(row);
      if (!parsed.success || seen.has(parsed.data.id)) return false;
      seen.add(parsed.data.id);
      return parsed.data.type === service;
    });
    if (at < 0) continue;
    const row = integrations[at] as Record<string, unknown>;
    if (row.webhook !== undefined) continue;
    const webhook: Record<string, unknown> = { enabled: legacy.enabled === true, token: legacy.token };
    if (typeof legacy.url === "string" && legacy.url !== "") webhook.url = legacy.url;
    integrations = integrations.map((r, i) => (i === at ? { ...row, webhook } : r));
    // What's left of the old entry is its defaults; the key goes.
    const rest = { ...webhooks };
    delete rest[service];
    webhooks = rest;
    changed = true;
  }
  if (!changed) return { value: raw, changed: false };
  return { value: { ...raw, settings: { ...raw.settings, webhooks }, integrations }, changed: true };
}
