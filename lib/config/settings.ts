// Settings reads and the settings PUT (#290 split).
import type { z } from "zod";
import {
  settingsSchema,
  mergeRules,
  type Config,
  type Settings,
  type Board,
  type Integration,
  type SettingsInput,
  type WidgetInstance,
} from "../schema";
import { mutate, readConfigInternal } from "./store";
import { keepIntegrationRefs } from "./media-feeds";
import { setMediaWho } from "../permissions";

export async function getSettings(): Promise<Settings> {
  return (await readConfigInternal()).settings;
}

// What server-rendered pages derive navigation from: the settings, the boards
// (the board links, #298) and the widget instances (the calendar link follows
// the calendar widgets, #297). Server-only: calendar credentials ride along.
export type SiteConfig = {
  settings: Settings;
  boards: Board[];
  widgets: WidgetInstance[];
  // Admin-only pages (Monitor) read these; never pass them to a client.
  integrations: Integration[];
};
export async function getSiteConfig(): Promise<SiteConfig> {
  const { settings, boards, widgets, integrations } = await readConfigInternal();
  return { settings, boards, widgets, integrations };
}

// Server-only: the apps whose cards show their service's figures (#1231),
// with the integrations that read them. Which one an app names is kept out of
// the config a page is given (stripSecrets), the admin's too.
export async function getFigureApps(): Promise<Pick<Config, "apps" | "integrations">> {
  const { apps, integrations } = await readConfigInternal();
  return { apps: apps.filter((a) => a.integration !== undefined || a.figures?.length), integrations };
}

// Server-only accessor for the calendar Basic-auth credentials. readPublicConfig
// redacts these (stripSecrets), so the home page — a public surface that fetches
// a private CalDAV/ICS feed server-side — reads them here instead of from the
// config it hands to client components, keeping them off any client-serializable
// object (#157). The CTRLCENTER_CALDAV_PASS env override is applied downstream in
// lib/calendar-fetch; this returns the stored values as-is.
// Per calendar widget (#297); empty credentials for an id that isn't one.
export async function getCalendarAuth(instanceId: string): Promise<{
  username: string;
  password: string;
}> {
  const w = (await readConfigInternal()).widgets.find((i) => i.id === instanceId);
  return w?.type === "calendar"
    ? { username: w.username, password: w.password }
    : { username: "", password: "" };
}

export async function updateSettings(
  partial: SettingsInput
): Promise<Settings> {
  return mutate((config) => {
    config.settings = mergeSettings(config.settings, partial);
    // A tab opened before an integration was removed still names it among
    // the Media page's feeds (#840): it's dropped, not stored.
    keepIntegrationRefs(config);
    // Who opens the Media page is kept in the permission sets (#1183).
    if (partial.media?.who !== undefined) setMediaWho(config, partial.media.who);
    // The setup's progress means nothing once it's over (#681).
    if (config.settings.setupComplete) delete config.settings.setupStep;
    return config.settings;
  });
}

// Apply a settings PUT (#287): each section sent is deep-merged into the
// stored one — plain objects key by key, arrays and scalars replaced,
// undefined ignored — so only what the admin changed moves. Lists the admin
// sends whole (feed cards, announcements, layout sections) replace, which is
// how removing an entry persists. A section the schema marks
// merge: "replace" (lib/schema/meta.ts) is swapped whole instead.
function mergeSettings(current: Settings, patch: SettingsInput): Settings {
  const next: Record<string, unknown> = { ...current };
  const shape = settingsSchema.shape as Record<string, z.ZodType>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const field = shape[key];
    next[key] =
      field && mergeRules.get(field)?.merge === "replace" ? value : deepMerge(next[key], value);
  }
  return next as Settings;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function deepMerge(base: unknown, patch: unknown): unknown {
  if (!isPlainObject(base) || !isPlainObject(patch)) return patch;
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (v !== undefined) out[k] = deepMerge(base[k], v);
  }
  return out;
}

// The sign-in settings (#504), each way of signing in saved whole: they're
// edited apart from the settings save (/api/sign-in), behind a recent
// confirmation.
export async function setSignIn(patch: Partial<Settings["signIn"]>): Promise<void> {
  await mutate((config) => {
    config.settings = { ...config.settings, signIn: { ...config.settings.signIn, ...patch } };
  });
}
