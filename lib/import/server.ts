// The server's half of an import (#544): reading the files against the
// config as it is, and turning the admin's picks into what the config
// stores, each checked as the admin's own forms' would be.
import { z } from "zod";
import { alertChannelSchema, appInputSchema, bookmarkInputSchema, integrationSchema } from "../schema";
import { readConfigInternal } from "../config";
import type { ImportMerge } from "../config/import";
import { iconSetIndex } from "../discovery-server";
import { readImport } from "./read";
import {
  MAX_IMPORT_APPS,
  MAX_IMPORT_BOOKMARKS,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_CHANNELS,
  MAX_IMPORT_FILES,
  MAX_IMPORT_INTEGRATIONS,
  type ImportPreview,
} from "./types";

export const filesSchema = z.object({
  files: z
    .array(z.object({ name: z.string().max(200), text: z.string() }))
    .min(1)
    .max(MAX_IMPORT_FILES, { message: `${MAX_IMPORT_FILES} files at most, pasted text counting as one.` })
    .refine((files) => files.reduce((n, f) => n + f.text.length, 0) <= MAX_IMPORT_BYTES, {
      message: "Those files are too big to import: 2 MB at most.",
    }),
});

export async function previewImport(files: z.infer<typeof filesSchema>["files"]): Promise<ImportPreview> {
  const [config, icons] = await Promise.all([readConfigInternal(), iconSetIndex()]);
  return readImport(files, { icons }, {
    groups: config.groups.map((g) => g.name),
    apps: config.apps,
    bookmarks: config.bookmarks,
    integrations: config.integrations,
    channels: config.settings.alerts.channels,
  });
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
});
type Picks = z.infer<typeof picksSchema>;

// A new app starts on a success or a redirect, as one added by hand does,
// whatever its check: a keyword or DNS check came in as "Any response"
// (#710), and a keyword check then passed on an error page holding its word.
const UP_OK = "200-399";

const appOf = (a: Record<string, unknown>) => {
  const check = (a.check ?? {}) as Record<string, unknown>;
  return appInputSchema.safeParse({
    name: a.name,
    subtitle: a.subtitle,
    url: a.url,
    icon: a.icon,
    groupName: a.group,
    onBoards: a.onBoards,
    monitor: check.monitor,
    checkType: check.checkType,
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
const bookmarkOf = (b: Record<string, unknown>) =>
  bookmarkInputSchema.safeParse({ name: b.name, url: b.url, icon: b.icon, groupName: b.group });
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
  const out: ImportMerge = { apps: [], bookmarks: [], integrations: [], channels: [], layout: picks.layout };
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
  const error =
    each(picks.apps, "app", appOf, (d) => out.apps.push(d)) ??
    each(picks.bookmarks, "bookmark", bookmarkOf, (d) => out.bookmarks.push(d)) ??
    each(picks.integrations, "integration", integrationOf, (d) => out.integrations.push(d)) ??
    each(picks.channels, "alert channel", channelOf, (d) => out.channels.push(d));
  return error ? { ok: false, error } : { ok: true, merge: out };
}
