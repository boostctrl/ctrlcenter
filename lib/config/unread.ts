// What the read of config.yaml couldn't take (#885). The read is lenient by
// design (#403, #423, #459): a row with a mistake in it is left out, and a
// setting that isn't valid falls back to its default, so one typo doesn't
// take every page down. This says what was left out and why, for the log
// and the admin's Overview; the writer keeps it in the file at the next
// save (lib/config-yaml.ts), so fixing the typo brings it back.
import { z } from "zod";
import {
  appItemSchema,
  boardSchema,
  bookmarkItemSchema,
  groupSchema,
  integrationSchema,
  settingsSchema,
  userSchema,
  widgetInstanceSchema,
  issueClause,
  type Config,
} from "../schema";

// One thing the read left out: where in the file, and why, in a clause.
// Never the value itself, which can be a secret.
export type UnreadEntry = { what: string; why: string };

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

// The schema a default, a fallback or an optional wraps.
function peel(schema: z.ZodType): z.ZodType {
  let s = schema;
  while (s instanceof z.ZodDefault || s instanceof z.ZodCatch || s instanceof z.ZodOptional) s = s.unwrap() as z.ZodType;
  return s;
}

// zod's message, except for a field left out, which it words for a developer.
function why(error: z.ZodError | undefined): string {
  if (!error) return "it couldn't be read";
  const issue = error.issues[0];
  if (issue.code === "invalid_type" && / received undefined$/.test(issue.message) && issue.path.length > 0)
    return `${issue.path.join(".")} is missing`;
  return issueClause(issue, 0);
}

// `value` with what `schema` won't take removed, as narrowly as it can be:
// a field inside a section before the whole section. Each removal is noted.
function settle(schema: z.ZodType, value: Record<string, unknown>, path: string, out: UnreadEntry[]): Record<string, unknown> {
  const shape = (peel(schema) as z.ZodObject).shape as Record<string, z.ZodType>;
  const next = { ...value };
  for (const [key, field] of Object.entries(shape)) {
    if (!(key in next)) continue;
    const first = field.safeParse(next[key]);
    if (first.success) continue;
    const at = `${path}.${key}`;
    if (peel(field) instanceof z.ZodObject && isPlainObject(next[key])) {
      const inner: UnreadEntry[] = [];
      const fixed = settle(field, next[key], at, inner);
      if (field.safeParse(fixed).success) {
        next[key] = fixed;
        out.push(...inner);
        continue;
      }
    }
    out.push({ what: at, why: why(first.error) });
    delete next[key];
  }
  return next;
}

// Signing in through a provider stays as strict as it was: a mistake there
// fails the load rather than quietly signing people in another way.
const STRICT_SETTINGS = new Set(["signIn"]);

// The settings a (migrated) config file holds, with what isn't valid taken
// out, so the read gives its default instead of failing every page (#885).
export function settleSettings(file: unknown, out: UnreadEntry[]): unknown {
  if (!isPlainObject(file) || file.settings === undefined) return file;
  const raw = file.settings;
  if (!isPlainObject(raw)) {
    if (raw === null) return file;
    out.push({ what: "settings", why: "it isn't a section of settings" });
    return { ...file, settings: {} };
  }
  if (settingsSchema.safeParse(raw).success) return file;
  const kept = Object.fromEntries(Object.entries(raw).filter(([k]) => STRICT_SETTINGS.has(k)));
  const loose = Object.fromEntries(Object.entries(raw).filter(([k]) => !STRICT_SETTINGS.has(k)));
  const settled = settle(settingsSchema, loose, "settings", out);
  return { ...file, settings: { ...settled, ...kept } };
}

// The lists of records, by where they are in the file, what one is called,
// the schema a row must pass, and whether the read keeps only the first
// valid row of an id (the others keep every one).
type List = { key: string; label: string; item: z.ZodType; firstOfId: boolean; read: (c: Config) => { id: string }[] };
const LISTS: List[] = [
  { key: "apps", label: "app", item: appItemSchema, firstOfId: false, read: (c) => c.apps },
  { key: "bookmarks", label: "bookmark", item: bookmarkItemSchema, firstOfId: false, read: (c) => c.bookmarks },
  { key: "groups", label: "group", item: groupSchema, firstOfId: true, read: (c) => c.groups },
  { key: "widgets", label: "card", item: widgetInstanceSchema, firstOfId: false, read: (c) => c.widgets },
  { key: "boards", label: "board", item: boardSchema, firstOfId: true, read: (c) => c.boards },
  { key: "integrations", label: "integration", item: integrationSchema, firstOfId: true, read: (c) => c.integrations },
  { key: "auth.users", label: "account", item: userSchema, firstOfId: false, read: (c) => c.auth.users },
];

function at(file: unknown, path: string): unknown {
  let v = file;
  for (const k of path.split(".")) v = isPlainObject(v) ? v[k] : undefined;
  return v;
}

// The rows of each list that the read left out: one with a mistake, a second
// with an id already used, or one past what the list holds.
export function unreadRows(file: unknown, config: Config): UnreadEntry[] {
  const out: UnreadEntry[] = [];
  for (const { key, label, item, firstOfId, read } of LISTS) {
    const rows = at(file, key);
    if (rows === undefined || rows === null) continue;
    if (!Array.isArray(rows)) {
      out.push({ what: key, why: "it isn't a list" });
      continue;
    }
    const ids = new Set(read(config).map((r) => r.id));
    const seen = new Set<string>();
    rows.forEach((row, i) => {
      const id = isPlainObject(row) && typeof row.id === "string" && row.id ? row.id : undefined;
      const name = id !== undefined ? `${label} "${id}"` : `${label} at position ${i + 1} of ${key}`;
      const parsed = item.safeParse(row);
      if (!parsed.success) return out.push({ what: name, why: why(parsed.error) });
      const valid = (parsed.data as { id: string }).id;
      if (firstOfId && seen.has(valid)) return out.push({ what: name, why: "another row has the same id" });
      seen.add(valid);
      if (!ids.has(valid)) out.push({ what: name, why: `there are more ${label}s than CtrlCenter holds` });
    });
  }
  return out;
}

// For the log and the Overview: "app "two" (name: Invalid input…)".
export const unreadLine = (e: UnreadEntry) => `${e.what} (${e.why})`;
