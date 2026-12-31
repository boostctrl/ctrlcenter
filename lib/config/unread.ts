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
  calendarPageSchema,
  cardLookSchema,
  groupSchema,
  integrationSchema,
  MAX_SENSORS,
  sensorEntitySchema,
  settingsSchema,
  themeEntrySchema,
  themeSchema,
  uploadedFontSchema,
  userSchema,
  widgetInstanceSchema,
  issueClause,
  configReadSchema,
  type Config,
} from "../schema";
import { unreadPermissions } from "../schema/permissions";
import { lenientItems } from "../schema/shared";
import { nearest } from "./near";

// One thing the read left out: where in the file, and why, in a clause.
// Never the value itself, which can be a secret. `at` is its path there, for
// one the config read is left without: a save keeps it by that (#1286).
// `card`: whose own look (#831) it's a part of, by the card's id. `kind`: a
// card or an integration of a kind this version doesn't have (#1459), which
// isn't a mistake where a newer one wrote it.
export type UnreadEntry = { what: string; why: string; at?: (string | number)[]; card?: string; kind?: true };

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
export type List = { key: string; label: string; item: z.ZodType; firstOfId: boolean; read: (c: Config) => { id: string }[] };
export const LISTS: List[] = [
  { key: "apps", label: "app", item: appItemSchema, firstOfId: false, read: (c) => c.apps },
  { key: "bookmarks", label: "bookmark", item: bookmarkItemSchema, firstOfId: false, read: (c) => c.bookmarks },
  { key: "groups", label: "group", item: groupSchema, firstOfId: true, read: (c) => c.groups },
  { key: "widgets", label: "card", item: widgetInstanceSchema, firstOfId: false, read: (c) => c.widgets },
  { key: "boards", label: "board", item: boardSchema, firstOfId: true, read: (c) => c.boards },
  { key: "integrations", label: "integration", item: integrationSchema, firstOfId: true, read: (c) => c.integrations },
  { key: "fonts", label: "font", item: uploadedFontSchema, firstOfId: true, read: (c) => c.fonts },
  { key: "auth.users", label: "account", item: userSchema, firstOfId: false, read: (c) => c.auth.users },
];

function at(file: unknown, path: string): unknown {
  let v = file;
  for (const k of path.split(".")) v = isPlainObject(v) ? v[k] : undefined;
  return v;
}

// A row of a list inside another, or of a list that isn't one of LISTS: by
// its id, key or name, or by its place.
export function rowName(row: unknown, i: number, where: string): string {
  if (isPlainObject(row))
    for (const k of ["id", "key", "name"]) if (typeof row[k] === "string" && row[k]) return `${where} "${row[k]}"`;
  return `${where}, item ${i + 1}`;
}

// The rows a lenient list anywhere under `schema` leaves out of `value` (#890):
// the themes, and the lists inside settings and inside a row (alert channels,
// status announcements, search bangs, webhook buttons, a board's layout rows,
// a card's items, an account's passkeys), which the read drops without a word.
function walk(schema: z.ZodType, value: unknown, where: string, out: UnreadEntry[]): void {
  if (value === undefined || value === null) return;
  const s = peel(schema);
  const item = lenientItems.get(s);
  if (item) {
    if (!Array.isArray(value)) return void out.push({ what: where, why: "it isn't a list" });
    value.forEach((row, i) => {
      const parsed = item.safeParse(row);
      if (!parsed.success) out.push({ what: rowName(row, i, where), why: why(parsed.error) });
      else walk(item, row, rowName(row, i, where), out);
    });
    return;
  }
  if (s instanceof z.ZodPipe) return walk(s.in as z.ZodType, value, where, out);
  if (s instanceof z.ZodArray) {
    if (Array.isArray(value)) value.forEach((row, i) => walk(s.element as z.ZodType, row, rowName(row, i, where), out));
    return;
  }
  if (!isPlainObject(value)) return;
  if (s instanceof z.ZodObject) {
    for (const [k, field] of Object.entries(s.shape as Record<string, z.ZodType>)) walk(field, value[k], `${where}.${k}`, out);
    return;
  }
  if (s instanceof z.ZodUnion) {
    // A card's kind: the option the row is.
    const option = (s.options as z.ZodType[]).find((o) => o.safeParse(value).success);
    if (option) walk(option, value, where, out);
  }
}

// The parts of a theme the read replaces with the default, or drops, when it
// doesn't know the value (#1286): each has a `.catch()`, so the theme parses
// and nothing else here hears of it. A theme's, a card's own look's (#831),
// a card's title and the holidays' country (#1261), an app's figures (#1231)
// and what a card of sensors calls each (#1233); the other settings and rows with one aren't said yet.
function lookReplaced(schema: z.ZodType, value: unknown, where: string, path: (string | number)[], out: UnreadEntry[]): void {
  const s = peel(schema);
  if (!isPlainObject(value) || !(s instanceof z.ZodObject)) return;
  for (const [key, field] of Object.entries(s.shape as Record<string, z.ZodType>)) {
    if (value[key] === undefined) continue;
    const parsed = peel(field).safeParse(value[key]);
    if (parsed.success) {
      // Its own parts may each fall back too: the text settings (#824).
      lookReplaced(field, value[key], `${where}.${key}`, [...path, key], out);
      continue;
    }
    // The names that work as a plain list: zod's own runs them together,
    // which breaks mid-name on a phone.
    const issue = parsed.error.issues[0];
    const names = issue.code === "invalid_value" && issue.path.length === 0 ? issue.values.filter((v) => v !== "").join(", ") : null;
    out.push({ what: `${where}.${key}`, why: names ? `it isn't one of ${names}` : why(parsed.error), at: [...path, key] });
  }
}

// An app's row, as far as its card's figures go (#1231).
const appFigures = z.object({ integration: appItemSchema.shape.integration, figures: appItemSchema.shape.figures, figuresFor: appItemSchema.shape.figuresFor });

// A card's row, as far as its own look goes: every type of card has it.
const cardLook = z.object({ look: cardLookSchema });

// And as far as its title goes, which some types hold to a length: one too
// long is read as none.
function cardTitle(row: unknown): z.ZodType {
  const options = widgetInstanceSchema.options as z.ZodObject[];
  const title = options.find((o) => o.safeParse(row).success)?.shape.title as z.ZodType | undefined;
  return z.object(title ? { title } : {});
}

// What a card of sensors calls each of them, and that it has more than it
// shows (#1233).
function sensorsOf(row: unknown, name: string, path: (string | number)[], out: UnreadEntry[]): void {
  if (!isPlainObject(row) || row.type !== "sensors" || !Array.isArray(row.entities)) return;
  let read = 0;
  row.entities.forEach((e, i) => {
    if (!sensorEntitySchema.safeParse(e).success) return;
    read += 1;
    lookReplaced(sensorEntitySchema, filled(e), rowName(e, i, `${name}.entities`), [...path, "entities", i], out);
  });
  if (read > MAX_SENSORS) out.push({ what: `${name}.entities`, why: `it has ${read}, and a card shows ${MAX_SENSORS}` });
}

// `section` without the keys left blank, which mean none and not a mistake.
const filled = (section: unknown): unknown =>
  isPlainObject(section) ? Object.fromEntries(Object.entries(section).filter(([, v]) => v !== null)) : section;

// The kinds a list's rows come in, by their `type`, or none.
function kindsOf(item: z.ZodType): readonly string[] {
  if (item instanceof z.ZodUnion) return (item.options as z.ZodObject[]).flatMap((o) => (o.shape.type instanceof z.ZodLiteral ? [...o.shape.type.values].map(String) : []));
  const type = item instanceof z.ZodObject ? peel(item.shape.type as z.ZodType) : null;
  return type instanceof z.ZodEnum ? type.options.map(String) : [];
}

// Why a row of a kind that isn't one of `kinds` was left out, in place of the
// schema's words, which list all there are; null for one that is.
function unknownKind(row: unknown, label: string, kinds: readonly string[]): Pick<UnreadEntry, "why" | "kind"> | null {
  if (kinds.length === 0 || !isPlainObject(row)) return null;
  if (row.type === undefined || row.type === null) return { why: "type is missing" };
  const type = String(row.type);
  if (kinds.includes(type)) return null;
  const like = nearest(type, kinds);
  return like ? { why: `its type isn't one this version knows: did you mean ${like}?` } : { why: `this version doesn't know this kind of ${label}`, kind: true };
}

// The rows of each list that the read left out: one with a mistake, a second
// with an id already used, or one past what the list holds; and those of the
// lists inside settings, the themes and each row (#890).
export function unreadRows(file: unknown, config: Config): UnreadEntry[] {
  const out: UnreadEntry[] = [];
  const shape = configReadSchema.shape;
  if (isPlainObject(file)) {
    walk(shape.settings, file.settings, "settings", out);
    walk(shape.themes, file.themes, "themes", out);
    lookReplaced(themeSchema, at(file, "settings.theme"), "settings.theme", ["settings", "theme"], out);
    lookReplaced(calendarPageSchema, filled(at(file, "settings.calendarPage")), "settings.calendarPage", ["settings", "calendarPage"], out);
    if (Array.isArray(file.themes))
      file.themes.forEach((row, i) => {
        // One that isn't valid as a whole is said above.
        if (themeEntrySchema.safeParse(row).success) lookReplaced(themeEntrySchema, row, rowName(row, i, "themes"), ["themes", i], out);
      });
  }
  out.push(...unreadPermissions(at(file, "auth.permissions")));
  for (const { key, label, item, firstOfId, read } of LISTS) {
    const rows = at(file, key);
    if (rows === undefined || rows === null) continue;
    if (!Array.isArray(rows)) {
      out.push({ what: key, why: "it isn't a list" });
      continue;
    }
    const ids = new Set(read(config).map((r) => r.id));
    const seen = new Set<string>();
    const kinds = kindsOf(item);
    rows.forEach((row, i) => {
      const id = isPlainObject(row) && typeof row.id === "string" && row.id ? row.id : undefined;
      const name = id !== undefined ? `${label} "${id}"` : `${label} at position ${i + 1} of ${key}`;
      const parsed = item.safeParse(row);
      if (!parsed.success) return out.push({ what: name, ...(unknownKind(row, label, kinds) ?? { why: why(parsed.error) }) });
      const valid = (parsed.data as { id: string }).id;
      if (firstOfId && seen.has(valid)) return out.push({ what: name, why: "another row has the same id" });
      seen.add(valid);
      if (!ids.has(valid)) return out.push({ what: name, why: `there are more ${label}s than CtrlCenter holds` });
      walk(item, row, name, out);
      if (key === "apps") lookReplaced(appFigures, filled(row), name, [key, i], out);
      if (key === "widgets") {
        lookReplaced(cardTitle(row), filled(row), name, [key, i], out);
        sensorsOf(row, name, [key, i], out);
        const parts: UnreadEntry[] = [];
        lookReplaced(cardLook, row, name, [key, i], parts);
        // Not one whose whole look isn't one (`look: none`).
        out.push(...parts.map((e) => (e.at!.length > 3 ? { ...e, card: valid } : e)));
      }
    });
  }
  return out;
}

// For the log and the Overview: "app "two" (name: Invalid input…)".
export const unreadLine = (e: UnreadEntry) => `${e.what} (${e.why})`;
