// Integrations (#189, #300): connections to other self-hosted services, shown
// only on the private Monitor dashboard (/admin/monitor). Since 3.0 they're a
// top-level list of instances — two Sonarrs, three Portainers — each with its
// own id (its Monitor URL, /admin/monitor/<id>), type, name and credentials.
// The type's facts live in lib/services/ids.ts (SERVICE_META).
//
// The credentials are secrets, and the URLs internal topology, so the whole
// list is admin-only: readPublicConfig drops it, and stripSecrets blanks it in
// anything serialized. Any text field may hold `${ENV_VAR}` references,
// resolved server-side at use time (lib/services/resolve.ts) and never sent to
// the browser.
//
// One shape serves every type: a WebUI login (username/password), an API
// key, or neither (Docker's socket proxy); each type reads the fields its
// SERVICE_META.credentials names.
import { z } from "zod";
import { MAX_OFFLINE_ALLOWED } from "../services/unifi-devices";
import { SERVICE_IDS } from "../services/ids";
import { wholeOf, listPatchOf } from "./input";
import { httpUrl, writtenAs } from "./shared";
import { WEBHOOK_SERVICES, type WebhookService } from "./webhooks";

const integrationId = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/);

// A Sonarr's, Radarr's or Seerr's own inbound webhook (#801): the address
// it posts its events to, /api/hooks/<type>?token=…, where the token alone
// says which integration posted, so two Sonarrs keep apart and one can be
// revoked without the other. The token is a credential the app makes,
// redacted and encrypted like the API key (mapIntegrationSecrets). `url` is
// where a report's "Open in …" leads when the event names no address;
// blank, the integration's own. Left out until the admin turns it on.
export const integrationWebhookSchema = z.object({
  enabled: z.boolean().catch(false).default(false),
  // No length cap: the read sees it encrypted (#370), longer than typed.
  token: z.string().catch("").default(""),
  url: httpUrl.or(z.literal("")).catch("").default(""),
});
export type IntegrationWebhook = z.infer<typeof integrationWebhookSchema>;

// The longest name an integration takes; its Name field says so (#1173).
export const MAX_INTEGRATION_NAME = 60;

export const integrationSchema = z.object({
  id: integrationId,
  type: z.enum(SERVICE_IDS),
  // What the admin calls it ("Sonarr 4K"); blank for the type's label.
  name: z.string().max(MAX_INTEGRATION_NAME).catch("").default(""),
  enabled: z.boolean().catch(true).default(true),
  url: z.string().catch("").default(""),
  // Where it opens in a browser (#1409), when that's neither its address
  // above, which CtrlCenter's server reads, nor its app's. Left out, those.
  openUrl: z.string().max(2000).optional().catch(undefined),
  username: z.string().catch("").default(""),
  password: z.string().catch("").default(""),
  apiKey: z.string().catch("").default(""),
  // Opt-in, default off: skip TLS certificate verification. Only honored by
  // clients that support it (UniFi) and only for an https URL — it exists for
  // controllers that ship a self-signed cert with no plaintext alternative.
  allowInsecureTls: z.boolean().catch(false).default(false),
  // The write-side opt-in (#201/#202/#203): default off, so a configured
  // integration stays read-only until the admin turns it on. Only the
  // action-capable types expose the toggle and honor it.
  allowActions: z.boolean().catch(false).default(false),
  // The health conditions that send alerts (#540), by the ids its type
  // lists (SERVICE_META's alertConditions): `alertOn: [pool, app]`. Each is
  // off until listed. Optional, so a list saved without it still saves.
  alertOn: z.array(z.string().max(32)).max(16).optional().catch(undefined),
  // How many minutes a condition has to last before it alerts, for the ones
  // that are about time (a download stalled, #540): `alertAfter: { stalled:
  // 45 }`. A condition not named here waits its type's own time
  // (SERVICE_META's `after.minutes`).
  alertAfter: z.record(z.string().max(32), z.number().int().min(1).max(10080)).optional().catch(undefined),
  // How many there can be before a condition about a count alerts (Seerr's
  // requests waiting, #1443): `alertOver: { waiting: 10 }`. A condition not
  // named here goes by its type's own number (SERVICE_META's `over.count`).
  alertOver: z.record(z.string().max(32), z.number().int().min(0).max(10_000)).optional().catch(undefined),
  // For a type that stands guard over another (Gluetun over qBittorrent,
  // #205): the id of the integration behind it, or `false` for none. Left
  // out, it is the first integration of the guarded type.
  guards: z
    .union([integrationId, z.literal(false)])
    .optional()
    .catch(undefined),
  // UniFi (#723): how many of its devices may be offline before it counts
  // as trouble, for gear that comes and goes (Wi-Fi cameras that aren't
  // fixed). Left out, none.
  offlineAllowed: z.number().int().min(0).max(MAX_OFFLINE_ALLOWED).optional().catch(undefined),
  // Docker (#650): the address a browser reaches the host's published
  // ports at, for the services discovery finds there ("192.168.1.10").
  // Left out, the socket proxy's own address, when a browser can use it.
  portsHost: z.string().max(253).optional().catch(undefined),
  // Sonarr, Radarr and Seerr (#801): its inbound webhook, above.
  webhook: integrationWebhookSchema.optional().catch(undefined),
});
export type Integration = z.infer<typeof integrationSchema>;

// As an admin's page has it: placeholders for the stored credentials, and which
// ones those stand for (lib/config/key-marks.ts), by the credential.
export type KeyMarks = { password?: string; apiKey?: string; webhook?: string };
export type MarkedIntegration = Integration & { marks?: KeyMarks };

// Whether an integration's type takes inbound webhooks, and which route it
// posts to.
export const webhookServiceOf = (i: Pick<Integration, "type">): WebhookService | null =>
  (WEBHOOK_SERVICES as readonly string[]).includes(i.type) ? (i.type as WebhookService) : null;

// An integration with each of its credentials through `fn`: the password,
// the API key and its inbound webhook's token. The one list of them, for
// the admin's view, a backup, a restore and the encryption at rest.
export function mapIntegrationSecrets(i: Integration, fn: (v: string, was?: string) => string, was?: Integration): Integration {
  return {
    ...i,
    password: fn(i.password, was?.password),
    apiKey: fn(i.apiKey, was?.apiKey),
    ...(i.webhook ? { webhook: { ...i.webhook, token: fn(i.webhook.token, was?.webhook?.token) } } : {}),
  };
}

// The shapes the clients take: a login, or a key. Kept so each client module
// can type its own slice.
export type UserPassIntegration = Pick<
  Integration,
  "enabled" | "url" | "username" | "password" | "allowInsecureTls" | "allowActions"
>;
export type ApiKeyIntegration = Pick<
  Integration,
  "enabled" | "url" | "apiKey" | "allowInsecureTls" | "allowActions"
>;

// How many integrations CtrlCenter keeps: more than the services it
// connects to (50 with Mealie, #1116), so one of each still leaves room for
// a second of some, and as many as the Monitor's history keeps
// (lib/monitor-history.ts).
export const MAX_INTEGRATIONS = 64;

// What adding one past the limit says, here and in the form (#1136: "Too
// big: expected array to have <=50 items").
export const INTEGRATIONS_FULL = `CtrlCenter keeps ${MAX_INTEGRATIONS} integrations, and has them: disconnect one to connect another.`;

// Stored leniently: an entry that won't parse is dropped, a repeated id keeps
// its first entry. The whole list is secret: stripSecrets empties it.
export const integrationsSchema = z
  .array(z.unknown())
  .catch([])
  .default([])
  .transform((rows): Integration[] => {
    const seen = new Set<string>();
    const out: Integration[] = [];
    for (const row of rows) {
      const parsed = integrationSchema.safeParse(row);
      if (!parsed.success || seen.has(parsed.data.id)) continue;
      seen.add(parsed.data.id);
      out.push(parsed.data);
    }
    return out.slice(0, MAX_INTEGRATIONS);
  })
  .register(writtenAs, { as: z.array(integrationSchema).max(MAX_INTEGRATIONS) });

// Admin input (PUT /api/integrations): the whole list, each entry complete.
// No URL-format check on purpose: a half-typed URL (a schemeless
// "192.168.1.10:8080" pasted from the service's own UI) shouldn't block the
// autosave. URLs are validated at use — serviceBase() (lib/services/http.ts)
// rejects a non-http(s) URL with a clear message on the Monitor tile and the
// Test button — so a bad value stays inert.
export const integrationsUpdateSchema = z
  .array(wholeOf(integrationSchema))
  .max(MAX_INTEGRATIONS, { message: INTEGRATIONS_FULL })
  .superRefine((list, ctx) => {
    const ids = new Set<string>();
    list.forEach((i, idx) => {
      if (ids.has(i.id)) ctx.addIssue({ code: "custom", message: "Duplicate integration id", path: [idx, "id"] });
      ids.add(i.id);
    });
  });

// The patch form (#396): see widgetInstancesPatchSchema. `was` (#1529) has the
// ones in `upsert` as the admin's page had them when their editors opened, so
// each keeps what was changed elsewhere since. They're only compared with.
export const integrationsPatchSchema = listPatchOf(wholeOf(integrationSchema)).extend({
  was: z.array(z.looseObject({ id: integrationId })).max(MAX_INTEGRATIONS).optional(),
});
