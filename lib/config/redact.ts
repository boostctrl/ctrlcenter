// What may leave the server (#290 split): the config minus the admin
// credential, and minus every field the schemas mark secret.
import { isDeepStrictEqual } from "node:util";
import { accountsOf } from "../accounts";
import { uniqueChannelLabels } from "../alert-channels";
import { keyMark } from "./key-marks";
import { FOUNDING_ACCOUNT_ID, userSchema, type User } from "../schema/auth";
import {
  alertChannelSchema,
  appItemSchema,
  settingsSchema,
  widgetInstanceSchema,
  redactSecrets,
  redactForAdmin,
  redactForExport,
  restoreAdminSecrets,
  restoreSecrets,
  mapIntegrationSecrets,
  SECRET_PLACEHOLDER,
  type AppItem,
  type Config,
  type Integration,
  type KeyMarks,
  type MarkedIntegration,
  type Settings,
  type SettingsInput,
  type WidgetInstance,
} from "../schema";
import { oidcSchema } from "../schema/sign-in";
import { webhookButtonSchema } from "../schema/webhooks";
import { integrationLabels } from "../services/ids";
import { instanceLabels } from "../widgets/labels";
import { samePlace } from "./same-place";

// The config without the admin credential — what's safe to send over the API
// (export) and the surface an import is allowed to replace. The password lives
// outside this: it's set only through the ChangePassword flow, never carried in
// a backup file. See replaceConfig and the /api/config route.
export function stripAuth(config: Config): Omit<Config, "auth"> {
  const rest = { ...config };
  delete (rest as Partial<Config>).auth;
  return rest;
}

// Blank the secret-bearing settings fields so a signed-out visitor can never
// receive them. Which fields those are is marked on the schemas themselves
// (secretFields in lib/schema/meta.ts, #287): the calendar Basic-auth
// credentials, the alert webhook URL and SMTP details, and — neutralized
// whole — the inbound webhook tokens and the integrations list (#189, #300:
// URLs map internal topology) — plus, per app, the push-check token (#294),
// and per widget instance, a calendar's credentials (#297). stripAuth only
// removes the top-level admin credential; these secrets live inside
// `settings` and the app rows, where they'd otherwise ride along in
// anything serialized from a public surface. readPublicConfig
// (lib/api-auth.ts) applies this so its result is genuinely safe to hand to a
// client component (#157), widget instances aside: their content is what the
// server fetches with, so a board sends each one's public shape instead
// (lib/widgets/public.ts, #380). The server-side consumers that need the real
// values read them separately — the calendar fetcher via getCalendarAuth, the
// alert poller and the monitor snapshot via readConfigInternal-backed
// accessors.
export function stripSecrets<
  T extends {
    settings: Settings;
    apps?: AppItem[];
    widgets?: WidgetInstance[];
    integrations?: Integration[];
  },
>(config: T): T {
  return {
    ...config,
    // Admin-only wholesale (#300): URLs, credentials, even which services run.
    ...(config.integrations ? { integrations: [] } : {}),
    settings: redactSecrets(settingsSchema, config.settings),
    ...(config.apps ? { apps: config.apps.map((a) => redactSecrets(appItemSchema, a)) } : {}),
    ...(config.widgets
      ? { widgets: config.widgets.map((w) => redactSecrets(widgetInstanceSchema, w)) }
      : {}),
  };
}


// The integration fields that are secrets (#300: password, API key, and its
// inbound webhook's token, #801; mapIntegrationSecrets): the whole list is
// admin-only on public surfaces, but a backup keeps the list and loses just
// these.
const isEnvRef = (v: string) => /^\$\{[A-Za-z_][A-Za-z0-9_]*\}$/.test(v.trim());

// A config for a backup without secrets (#366): every credential blanked
// (environment references kept), a calendar's address among them (#380),
// the rest as stored, so the file imports cleanly and restoreImportSecrets
// fills the blanks from the instance.
export function stripExportSecrets<T extends Omit<Config, "auth">>(config: T): T {
  return {
    ...config,
    settings: redactForExport(settingsSchema, config.settings),
    apps: config.apps.map((a) => redactForExport(appItemSchema, a)),
    widgets: config.widgets.map((w) => redactForExport(widgetInstanceSchema, w)),
    integrations: config.integrations.map((i) => mapIntegrationSecrets(i, (v) => (isEnvRef(v) ? v : ""))),
  };
}

// The accounts as a backup carries them (#423): with secrets, as stored
// (password hash and second factor included); without, the roster only —
// name, role, groups, enabled — each to be given a password by an admin
// after a restore, so the file holds nothing that opens a way in.
export function accountsForExport(auth: Config["auth"], withSecrets: boolean): User[] {
  return accountsOf(auth).map((u) =>
    withSecrets
      ? u
      : userSchema.parse({
          id: u.id,
          name: u.name,
          role: u.role,
          enabled: u.enabled,
          groups: u.groups,
          createdAt: u.createdAt,
          mustChangePassword: true,
          requireTwoFactor: u.requireTwoFactor,
        })
  );
}

// The accounts after a restore (#423): the instance's own stay exactly as
// they are, the founding admin first among them, and the file adds the ones
// the instance lacks. A backup can never change or remove an account that
// exists, or replace the admin's credential.
export function mergeImportedAccounts(stored: Config["auth"], incoming: User[]): User[] {
  const mine = accountsOf(stored);
  const have = new Set(mine.map((u) => u.id));
  return [...mine, ...incoming.filter((u) => !have.has(u.id) && u.id !== FOUNDING_ACCOUNT_ID)];
}

// A backup being restored with every blank secret filled from what the
// instance holds (#366), matched by id, so a secret-less export restores
// without wiping credentials. A file carrying its own secrets keeps them. One
// that has a service at another address than here gets none for it: `moved`
// gets the names of those, whose passwords are to be entered again.
export function restoreImportSecrets(incoming: Config, stored: Config, moved: string[] = []): Config {
  const blank = (v: string) => v === "";
  const there = <T extends { id: string }>(list: readonly T[], id: string): T | undefined => list.find((o) => o.id === id);
  // What `fill` makes of `then`, where that's sent where it is now.
  const fill = <T>(then: T, now: T | undefined, name: string, restore: (then: T, now: T) => T): T => {
    if (now === undefined) return then;
    const filled = restore(then, now);
    if (samePlace(then, now, blank)) return filled;
    if (!isDeepStrictEqual(filled, then)) moved.push(name);
    return then;
  };
  const labels = integrationLabels(incoming.integrations);
  const cards = instanceLabels(incoming.widgets, labels);
  const channels = uniqueChannelLabels(incoming.settings.alerts.channels);
  const { settings } = incoming;
  // What's in no list has its own place: the sign-in provider's is its issuer.
  // The inbound webhooks' tokens are sent nowhere.
  const filled: Settings = {
    ...restoreSecrets(settingsSchema, { ...settings, signIn: stored.settings.signIn, alerts: stored.settings.alerts }, stored.settings),
    signIn: { ...settings.signIn, oidc: fill(settings.signIn.oidc, stored.settings.signIn.oidc, "The sign-in provider", (o, was) => restoreSecrets(oidcSchema, o, was)) },
    alerts: { ...settings.alerts, channels: settings.alerts.channels.map((c) => fill(c, there(stored.settings.alerts.channels, c.id), channels.get(c.id)!, (o, was) => restoreSecrets(alertChannelSchema, o, was))) },
  };
  filled.webhooks = { ...filled.webhooks, buttons: settings.webhooks.buttons.map((b) => fill(b, there(stored.settings.webhooks.buttons, b.id), b.name || b.id, (o, was) => restoreSecrets(webhookButtonSchema, o, was))) };
  return {
    ...incoming,
    settings: filled,
    apps: incoming.apps.map((a) =>
      restoreSecrets(appItemSchema, a, stored.apps.find((o) => o.id === a.id))
    ),
    widgets: incoming.widgets.map((w) => fill(w, there(stored.widgets, w.id), cards[w.id], (o, was) => restoreSecrets(widgetInstanceSchema, o, was))),
    integrations: incoming.integrations.map((i) => {
      const was = there(stored.integrations, i.id);
      if (!was) return i;
      // Its inbound webhook's token is sent nowhere. A backup from before each
      // had its own (#801) has none: the one this instance has stays.
      const webhook = i.webhook ? { ...i.webhook, token: i.webhook.token || (was.webhook?.token ?? "") } : was.webhook;
      return fill({ ...i, ...(webhook ? { webhook } : {}) }, was, labels[i.id], (o, w) => mapIntegrationSecrets(o, (v, old) => (v === "" && old !== undefined ? old : v), w));
    }),
  };
}

// --- The admin's own view (#382) ---
//
// A signed-in admin's page and APIs carry the settings, widgets and
// integrations for editing, but not the credentials in them: each stored
// password, key or token arrives as SECRET_PLACEHOLDER, and a save that still
// carries the placeholder keeps the stored value. A session someone else got
// hold of can then edit the forms but not read the secrets out of them; the
// admin replaces a credential by typing a new one and clears it by emptying
// the field. Environment references are shown as they are.

export function settingsForAdmin(settings: Settings): Settings {
  return redactForAdmin(settingsSchema, settings);
}
export function widgetForAdmin(widget: WidgetInstance): WidgetInstance {
  return redactForAdmin(widgetInstanceSchema, widget);
}
export function integrationsForAdmin(list: Integration[]): MarkedIntegration[] {
  return list.map((i) => {
    const marks: KeyMarks = {};
    const hide = (field: keyof KeyMarks, v: string) => {
      if (v === "" || isEnvRef(v)) return v;
      marks[field] = keyMark(i.id, field, v);
      return SECRET_PLACEHOLDER;
    };
    return {
      ...i,
      password: hide("password", i.password),
      apiKey: hide("apiKey", i.apiKey),
      ...(i.webhook ? { webhook: { ...i.webhook, token: hide("webhook", i.webhook.token) } } : {}),
      marks,
    };
  });
}

// A settings patch, widget list or integrations list from the admin's forms
// with the placeholders filled back in from what is stored.
export function restoreSettingsPatch(patch: SettingsInput, stored: Settings): SettingsInput {
  return restoreAdminSecrets(settingsSchema, patch, stored);
}
export function restoreWidgets(incoming: WidgetInstance[], stored: WidgetInstance[]): WidgetInstance[] {
  return incoming.map((w) =>
    restoreAdminSecrets(widgetInstanceSchema, w, stored.find((o) => o.id === w.id))
  );
}
export function restoreIntegrations(incoming: Integration[], stored: Integration[]): Integration[] {
  return incoming.map((i) => {
    const was = stored.find((o) => o.id === i.id);
    // Its inbound webhook is the Inbound webhooks page's (#801): a save that
    // leaves it out, such as an editor's from before it was turned on,
    // keeps the stored one.
    const whole = !i.webhook && was?.webhook ? { ...i, webhook: was.webhook } : i;
    // One that isn't stored, as it was disconnected meanwhile, has none to stand
    // for: the dots themselves were kept as its key.
    return mapIntegrationSecrets(whole, (v, old) => (v === SECRET_PLACEHOLDER ? (old ?? "") : v), was);
  });
}
