// Who posted an inbound webhook (#801): each Sonarr, Radarr and Seerr
// integration has its own token, so the token alone says which one it was.
// The webhook set up for a type before that (settings.webhooks.sonarr …)
// still answers while the type has no integration to move to
// (lib/config-migrate-webhooks.ts), as the type itself.
import { timingSafeEqual } from "node:crypto";
import { webhookServiceOf, type Config, type Integration, type WebhookService } from "./schema";
import { expandEnvRefs } from "./secrets";
import { isSealed } from "./config-crypto";
import { openAddress } from "./integration-open";
import { SERVICE_LABELS, integrationLabels } from "./services/ids";

// Constant-time token comparison. Length is checked first (a length mismatch
// can't be constant-time anyway, and the token is a random secret, so its length
// isn't sensitive); equal-length buffers then go through timingSafeEqual.
// A token still encrypted is one the key couldn't open: its ciphertext is in
// config.yaml for anyone with a copy to read, so it opens nothing.
export function tokenMatches(provided: string, expected: string): boolean {
  if (!expected || isSealed(expected)) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

// The integrations of a type that takes webhooks, in the config's order.
export const webhookIntegrations = (integrations: readonly Integration[], service?: WebhookService): Integration[] =>
  integrations.filter((i) => {
    const s = webhookServiceOf(i);
    return s !== null && (service === undefined || s === service);
  });

// An integration's webhook token as it's compared: an environment
// reference expanded, like its API key.
export const webhookToken = (i: Integration): string => expandEnvRefs(i.webhook?.token ?? "").trim();

export type WebhookSource = {
  // The integration that posted; none for the type's old shared webhook.
  id?: string;
  // What heads its reports: the integration's own name, where it has one.
  name?: string;
  // What stands in for the type's name when neither it nor the event names
  // one: "Sonarr 2" for a second one left unnamed.
  label?: string;
  // Where "Open in …" leads when the event names no address.
  url: string;
};

// The source a token belongs to, or null: the master switch off, no such
// token, or its webhook off, all alike, so the endpoint never says which
// exist. Every candidate is compared, so the time taken doesn't say which
// one matched.
export function findWebhookSource(
  config: Pick<Config, "settings" | "integrations" | "apps">,
  service: WebhookService,
  token: string
): WebhookSource | null {
  const { webhooks } = config.settings;
  if (!webhooks.enabled || !token) return null;
  let found: WebhookSource | null = null;
  const labels = integrationLabels(config.integrations);
  for (const i of webhookIntegrations(config.integrations, service)) {
    const hit = tokenMatches(token, webhookToken(i));
    if (hit && i.webhook?.enabled && !found) {
      // Its label, as everywhere else in the app ("Sonarr 4K"). One left
      // unnamed lets the event's own instance name head it, as before, and
      // its label ("Sonarr 2") stands in when the event names none.
      const label = labels[i.id];
      found = {
        id: i.id,
        name: i.name.trim() ? label : undefined,
        label: label !== SERVICE_LABELS[i.type] ? label : undefined,
        url: i.webhook.url || (openAddress(i, config.integrations, config.apps, expandEnvRefs) ?? ""),
      };
    }
  }
  const legacy = webhooks[service];
  if (tokenMatches(token, legacy.token) && legacy.enabled && !found) found = { url: legacy.url };
  return found;
}
