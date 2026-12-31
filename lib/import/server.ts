// The server's half of an import (#544): reading the files against the
// config as it is, and turning the admin's picks into what the config
// stores, each checked as the admin's own forms' would be.
import { z } from "zod";
import { alertChannelSchema, appInputSchema, bookmarkInputSchema, integrationSchema } from "../schema";
import { readConfigInternal } from "../config";
import { homeShowsGroup, type ImportMerge } from "../config/import";
import type { AppInput } from "../config/items";
import { iconSetIndex } from "../discovery-server";
import { readImport } from "./read";
import { MAX_BUNDLED_ICONS, deleteIcon, listIcons, readIcon, saveIcon } from "../uploads";
import { MAX_IMPORT_ICONS, fromDataAddress, iconKey } from "./icons";
import {
  IMPORTED_ICON,
  MAX_IMPORT_APPS,
  MAX_IMPORT_BINARY_BYTES,
  MAX_IMPORT_BOOKMARKS,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_CHANNELS,
  MAX_IMPORT_FILES,
  MAX_IMPORT_INTEGRATIONS,
  IMPORT_UP_OK,
  type ImportPreview,
} from "./types";

export const filesSchema = z.object({
  files: z
    .array(z.object({ name: z.string().max(200), text: z.string().default(""), data: z.string().optional() }))
    .min(1)
    .max(MAX_IMPORT_FILES, { message: `${MAX_IMPORT_FILES} files at most, pasted text counting as one.` })
    .refine((files) => files.reduce((n, f) => n + f.text.length, 0) <= MAX_IMPORT_BYTES, {
      message: "Those files are too big to import: 2 MB at most.",
    })
    // A Flame database or a zip of its folder (#756), one at a time.
    .refine((files) => files.reduce((n, f) => n + (f.data?.length ?? 0), 0) <= Math.ceil((MAX_IMPORT_BINARY_BYTES * 4) / 3) + 4, {
      message: `A database or a zip is ${MAX_IMPORT_BINARY_BYTES / 1024 / 1024} MB at most, and one import reads one.`,
    }),
});

export async function previewImport(files: z.infer<typeof filesSchema>["files"]): Promise<ImportPreview> {
  const [config, icons] = await Promise.all([readConfigInternal(), iconSetIndex()]);
  const p = readImport(files, { icons, confirmations: config.settings.alerts.confirmations, alertsOff: !config.settings.alerts.enabled }, {
    groups: config.groups.map((g) => g.name),
    apps: config.apps,
    statusInterval: config.settings.statusInterval,
    bookmarks: config.bookmarks,
    integrations: config.integrations,
    channels: config.settings.alerts.channels,
  });
  // No offer of a card for a group the home page shows already (#756).
  if (p.cardFor && homeShowsGroup(config, p.cardFor)) delete p.cardFor;
  return p;
}

// What the admin picked, as the preview gave it: no more of each than the
// preview lists (#657).
const picks = (max: number, noun: string) =>
  z
    .array(z.record(z.string(), z.unknown()))
    .max(max, { message: `One import brings in ${max} ${noun} at most.` })
    .default([]);
export const picksSchema = z.object({
  apps: picks(MAX_IMPORT_APPS, "apps"),
  bookmarks: picks(MAX_IMPORT_BOOKMARKS, "bookmarks"),
  integrations: picks(MAX_IMPORT_INTEGRATIONS, "integrations"),
  channels: picks(MAX_IMPORT_CHANNELS, "alert channels"),
  // Lay the home board out with an Applications card per group the picked
  // apps are in (#778), as the preview offered for a Homepage file.
  layout: z.boolean().default(false),
  // An Applications card on the home page for this group, as the preview
  // offered for Flame's apps (#756), unless it shows them already.
  card: z.string().trim().max(60).optional(),
  // Keep what the source showed to everyone so (#756): the picked items
  // marked `everyone` come in for everyone, not only members.
  everyone: z.boolean().default(false),
  // The icons that came with the files (#756), as the preview gave them,
  // for the picked items that use them.
  icons: z
    .record(z.string().regex(/^[0-9a-f]{16}$/), z.string())
    .refine((v) => Object.keys(v).length <= MAX_IMPORT_ICONS, { message: `One import brings in ${MAX_IMPORT_ICONS} icons at most.` })
    .default({}),
});
type Picks = z.infer<typeof picksSchema>;

// A new app starts on a success or a redirect, as one added by hand does,
// whatever its check: a keyword or DNS check came in as "Any response"
// (#710), and a keyword check then passed on an error page holding its word.
const UP_OK = IMPORT_UP_OK;

// `everyone`: the admin asked to keep what the source showed to everyone so.
const shownToAll = (v: Record<string, unknown>, everyone: boolean) => (everyone && v.everyone === true ? { private: false } : {});
const appOf = (a: Record<string, unknown>, everyone = false) => {
  const check = (a.check ?? {}) as Record<string, unknown>;
  return appInputSchema.safeParse({
    ...shownToAll(a, everyone),
    name: a.name,
    subtitle: a.subtitle,
    url: a.url,
    icon: a.icon,
    groupName: a.group,
    onBoards: a.onBoards,
    monitor: check.monitor,
    checkType: check.checkType,
    checkUrl: check.checkUrl,
    port: check.port,
    keyword: check.keyword,
    dnsName: check.dnsName,
    jsonQuery: check.jsonQuery,
    expectStatus: check.expectStatus ?? UP_OK,
    interval: check.interval,
    timeout: check.timeout,
    retries: check.retries,
    certWarnDays: check.certWarnDays,
  });
};
const bookmarkOf = (b: Record<string, unknown>, everyone = false) =>
  bookmarkInputSchema.safeParse({ ...shownToAll(b, everyone), name: b.name, url: b.url, icon: b.icon, groupName: b.group });
const integrationOf = (i: Record<string, unknown>) =>
  integrationSchema.omit({ id: true }).safeParse({
    type: i.type,
    name: i.name,
    url: i.url,
    username: i.username,
    password: i.password,
    apiKey: i.apiKey,
    enabled: true,
  });
const channelOf = (c: Record<string, unknown>) =>
  alertChannelSchema.omit({ id: true }).safeParse({
    type: c.type,
    name: c.name,
    ...(c.format !== undefined ? { format: c.format } : {}),
    url: c.url ?? "",
    token: c.token ?? "",
    chatId: c.chatId ?? "",
    userKey: c.userKey ?? "",
    ...(c.smtp !== undefined ? { smtp: c.smtp } : {}),
  });

// The picks as the config stores them, or what's wrong with the first that
// won't be.
export function mergeOf(picks: Picks): { ok: true; merge: ImportMerge } | { ok: false; error: string } {
  const out: ImportMerge = { apps: [], bookmarks: [], integrations: [], channels: [], checks: [], layout: picks.layout, ...(picks.card ? { card: picks.card } : {}) };
  const each = <T,>(
    list: Record<string, unknown>[],
    noun: string,
    parse: (v: Record<string, unknown>) => z.ZodSafeParseResult<T>,
    keep: (d: T) => void
  ): string | null => {
    for (const v of list) {
      const r = parse(v);
      if (!r.success) {
        const issue = r.error.issues[0];
        const name = typeof v.name === "string" && v.name ? `"${v.name}" ` : "";
        return `The ${noun} ${name}can't be added: ${issue.path.join(".") || "it"}: ${issue.message}`;
      }
      keep(r.data);
    }
    return null;
  };
  // One whose check goes on an app that's here brings nothing else (#1396).
  const bringsCheck = (v: Record<string, unknown>) => v.onto !== undefined;
  const checkFor = (v: Record<string, unknown>): z.ZodSafeParseResult<{ id: string; check: AppInput }> => {
    const id = z.object({ onto: z.object({ id: z.string() }) }).safeParse(v);
    const app = appOf(v);
    return !id.success ? (id as z.ZodSafeParseError<never>) : !app.success ? (app as z.ZodSafeParseError<never>) : { success: true, data: { id: id.data.onto.id, check: app.data } };
  };
  const error =
    each(picks.apps.filter((v) => !bringsCheck(v)), "app", (v) => appOf(v, picks.everyone), (d) => out.apps.push(d)) ??
    each(picks.apps.filter(bringsCheck), "check", checkFor, (d) => out.checks.push(d)) ??
    each(picks.bookmarks, "bookmark", (v) => bookmarkOf(v, picks.everyone), (d) => out.bookmarks.push(d)) ??
    each(picks.integrations, "integration", integrationOf, (d) => out.integrations.push(d)) ??
    each(picks.channels, "alert channel", channelOf, (d) => out.channels.push(d));
  return error ? { ok: false, error } : { ok: true, merge: out };
}

// The icons the picked apps and bookmarks use that came with the files
// (#756), stored as uploaded icons, each once, named for the first item using
// it; the items then point at them. One the library has already, byte for
// byte, is used as it is, so importing a zip twice stores nothing twice. The
// library stays within what a backup can restore (MAX_BUNDLED_ICONS): past
// it, an item comes in with no icon, and `left` counts those icons. One that
// isn't an image an icon may be leaves its items with none. `names`: what
// was stored, to remove again when the import doesn't go through.
export async function storeImportedIcons(
  merge: ImportMerge,
  icons: Record<string, string>
): Promise<{ names: string[]; left: number }> {
  const stored = new Map<string, string>();
  const names: string[] = [];
  let left = 0;
  const wanted = new Set(
    [...merge.apps, ...merge.bookmarks].filter((i) => i.icon.startsWith(IMPORTED_ICON)).map((i) => i.icon.slice(IMPORTED_ICON.length))
  );
  // What the library has, by its bytes' key, only when something's wanted.
  const library = new Map<string, string>();
  let room = MAX_BUNDLED_ICONS;
  if (wanted.size > 0) {
    const have = await listIcons();
    room -= have.length;
    for (const { name, url } of have) {
      const icon = await readIcon(name);
      if (icon) library.set(iconKey(new Uint8Array(icon.data)), url);
    }
  }
  const resolve = async (icon: string, name: string): Promise<string> => {
    if (!icon.startsWith(IMPORTED_ICON)) return icon;
    const key = icon.slice(IMPORTED_ICON.length);
    const known = stored.get(key);
    if (known !== undefined) return known;
    const raw = Object.hasOwn(icons, key) ? icons[key] : undefined;
    const image = raw ? fromDataAddress(raw) : null;
    let url = "";
    if (image) {
      const same = library.get(iconKey(image.bytes));
      if (same) url = same;
      else if (names.length < room) {
        const saved = await saveIcon(name, image.type, image.bytes);
        names.push(saved.name);
        url = saved.url;
      } else left++;
    }
    stored.set(key, url);
    return url;
  };
  try {
    for (const a of merge.apps) a.icon = await resolve(a.icon, a.name);
    for (const b of merge.bookmarks) b.icon = await resolve(b.icon, b.name);
  } catch (e) {
    await forgetImportedIcons(names);
    throw e;
  }
  return { names, left };
}

export async function forgetImportedIcons(names: string[]): Promise<void> {
  await Promise.all(names.map((n) => deleteIcon(n)));
}
