// Inbound webhooks from Sonarr/Radarr/Seerr.
import { z } from "zod";
import { patchOf } from "./input";
import { secretFields } from "./meta";
import { httpUrl, lenientArray } from "./shared";

// Inbound webhooks (#204): Sonarr/Radarr/Seerr POST an event to us
// ("download complete", "request needs approval", "health issue") and we relay
// it out through the same alert channels as uptime alerts (settings.alerts).
// Polling answers "what's the state now"; this answers "something just
// happened". Each service carries its own token so one can be revoked without
// breaking the others; the token gates the public /api/hooks/<service> route.
// The token is a shared secret the app generates — redacted from public config
// reads (stripSecrets) like the other credentials.
export const WEBHOOK_SERVICES = ["sonarr", "radarr", "seerr"] as const;
export type WebhookService = (typeof WEBHOOK_SERVICES)[number];

export const webhookServiceSchema = z.object({
  enabled: z.boolean().default(false),
  // A credential (#382): the admin's forms get a placeholder and reveal it
  // behind a confirmation. The one field here a backup without secrets
  // leaves out (#437).
  token: z.string().default("").register(secretFields, { redact: "blank", credential: true }),
  // The app's own address (#352): where the email report's "Open in …"
  // button and the push channels' link lead when the payload names none.
  // Seerr's payload never does; Sonarr's and Radarr's carry their
  // applicationUrl once that is set in their own settings, and that wins.
  // Empty = no such link, so a config from before this field reads the
  // same. Input must be http(s) or blank (the derived update schema keeps
  // the union); a hand-edited stored value that is neither reads as blank
  // rather than failing the whole config.
  url: httpUrl.or(z.literal("")).catch("").default(""),
});
export type WebhookServiceConfig = z.infer<typeof webhookServiceSchema>;

const webhookService = () =>
  webhookServiceSchema.default(webhookServiceSchema.parse({}));

// Outbound buttons (#546): a request the admin defines (a name, a method, an
// address and a body) and runs from the command palette, to set a Home
// Assistant scene going or start a script on another box. The address
// usually carries the receiver's secret (a webhook id, a token), so it's a
// credential: the admin's form gets a placeholder, and a backup without
// secrets leaves it out. The body is the admin's to see; a backup without
// secrets leaves it out too. Checked for http(s) when it runs, not here, so
// the placeholder can stand in for a stored one.
export const WEBHOOK_BUTTON_METHODS = ["POST", "GET", "PUT", "PATCH", "DELETE"] as const;
export type WebhookButtonMethod = (typeof WEBHOOK_BUTTON_METHODS)[number];
export const MAX_WEBHOOK_BUTTONS = 20;
export const WEBHOOK_BUTTON_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const webhookButtonSchema = z.object({
  id: z.string().regex(WEBHOOK_BUTTON_ID),
  name: z.string().trim().max(60).default(""),
  method: z.enum(WEBHOOK_BUTTON_METHODS).catch("POST").default("POST"),
  url: z.string().trim().max(2048).default("").register(secretFields, { redact: "blank", credential: true }),
  body: z.string().max(4000).default("").register(secretFields, { redact: "blank" }),
  // A button that can't be undone (a reboot, a shutdown) asks to be pressed
  // again, and for a recent confirmation that it's the admin.
  confirm: z.boolean().default(false),
});
export type WebhookButton = z.infer<typeof webhookButtonSchema>;

// What a burst may hold together (#359): like events only — a season's
// episodes, a batch of movies, a run of requests, each its own notification
// — everything one app (one sender instance) posts in the window, or
// everything every service posts, as one notification listing each group.
export const DIGEST_SCOPES = ["event", "app", "all"] as const;
export type DigestScope = (typeof DIGEST_SCOPES)[number];

export const webhooksSchema = z.object({
  // Master switch for the inbound endpoint. Off = the route rejects everything
  // even if a token matches, so pasting a URL somewhere can't quietly re-open it.
  enabled: z.boolean().default(false),
  // How long a burst of like events (a season's episodes, one event each) is
  // held before going out as one notification (#346): the wait after the
  // last event, in seconds. 0 relays each event as it arrives. The hard cap
  // on a burst that never goes quiet is five windows, ten minutes at most.
  digestSeconds: z.number().int().min(0).max(300).default(60),
  // Which events share a burst (#359): like events, everything from one
  // app, or everything. Nothing when the window is off.
  digestScope: z.enum(DIGEST_SCOPES).default("event"),
  // What the report carries (#347; lib/webhook-email.ts), on every channel
  // that shows one (#534): the poster beside the headline, the facts table
  // (quality, size, release group, indexer, requester…) and the synopsis —
  // an overview can spoil an episode. A channel sending one line sends it
  // regardless. All on by default, so a config from before these existed
  // reads the same.
  poster: z.boolean().default(true),
  facts: z.boolean().default(true),
  synopsis: z.boolean().default(true),
  // Put in front of every webhook email subject and push title, for a mail
  // rule to file on.
  // Short: it counts toward the subject's 78-character cap, and the renderer
  // cleans it like any other header text.
  subjectPrefix: z.string().max(40).default(""),
  sonarr: webhookService(),
  radarr: webhookService(),
  seerr: webhookService(),
  buttons: lenientArray(webhookButtonSchema).default([]),
});
export type WebhooksConfig = z.infer<typeof webhooksSchema>;

// Admin input, derived from the stored schema (lib/schema/input.ts). Tokens
// are stored leniently (the app generates them; there's no user input to
// validate).
export const webhooksUpdateSchema = patchOf(webhooksSchema);
