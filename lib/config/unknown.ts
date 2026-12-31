// The keys config.yaml holds that this version doesn't know (#1459): a newer
// one's, after going back to this one, or a name with a slip in it. The read
// goes without them. A save keeps them where they are (lib/config-yaml.ts),
// and the log and the admin's Overview name them.
//
// Never their values: one may be a newer version's password, which nothing
// here knows to hide. Nor a name that doesn't look like one, which could be
// a value that lost its place.
//
// A key this version does know, whose value it can't read, isn't one of
// these: ./unread.ts says those.
import { z } from "zod";
import { configReadSchema } from "../schema";
import { lenientItems, writtenAs } from "../schema/shared";
import { nearest } from "./near";
import { LISTS, rowName } from "./unread";

// `like`: the key this version does know there that it was probably meant to be.
// `first`: whether that's one the Overview says before other advice. `seen`:
// who can see the item it's on, as it's read (./shown-to.ts).
export type UnknownKey = { what: string; at: (string | number)[]; like?: string; first?: true; seen?: string };

// Said first, as a misspelled setting is easier to miss: by its name, and any
// key of an `audience`.
const FIRST = new Set(["visibility", "private", "audience", "onBoards", "figuresFor", "who", "leaveOut", "permissions", "requireTwoFactor"]);

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const PLAIN_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;

// What a list's rows are called, by where it is.
const ROW = new Map(LISTS.map((l) => [l.key, l.label]));

// lib/schema/permissions.ts says what isn't a set, and keeps it.
const SAID_ELSEWHERE = new Set(["auth.permissions"]);

function walk(schema: z.ZodType, value: unknown, where: string, at: (string | number)[], out: UnknownKey[]): void {
  if (value === undefined || value === null || SAID_ELSEWHERE.has(at.join("."))) return;
  let s = schema;
  for (;;) {
    const as = writtenAs.get(s)?.as as z.ZodType | undefined;
    if (as) s = as;
    else if (s instanceof z.ZodDefault || s instanceof z.ZodCatch || s instanceof z.ZodOptional || s instanceof z.ZodNullable) s = s.unwrap() as z.ZodType;
    else if (s instanceof z.ZodPipe && !lenientItems.has(s)) s = s.in as z.ZodType;
    else break;
  }
  const item = lenientItems.get(s) ?? (s instanceof z.ZodArray ? (s.element as z.ZodType) : undefined);
  if (item) {
    if (!Array.isArray(value)) return;
    const label = ROW.get(at.join("."));
    value.forEach((row, i) => {
      // One the read leaves out is kept whole, and said as that.
      if (!isPlainObject(row) || !item.safeParse(row).success) return;
      const name = label && typeof row.id === "string" ? `${label} "${row.id}"` : rowName(row, i, where);
      walk(item, row, name, [...at, i], out);
    });
    return;
  }
  if (!isPlainObject(value)) return;
  if (s instanceof z.ZodUnion) {
    // A card's kind: the option the row is.
    const option = (s.options as z.ZodType[]).find((o) => o.safeParse(value).success);
    if (option) walk(option, value, where, at, out);
    return;
  }
  if (s instanceof z.ZodRecord) {
    for (const [k, v] of Object.entries(value)) walk(s.valueType as z.ZodType, v, `${where}.${k}`, [...at, k], out);
    return;
  }
  if (!(s instanceof z.ZodObject)) return;
  const shape = s.shape as Record<string, z.ZodType>;
  for (const [k, v] of Object.entries(value)) {
    const known = Object.hasOwn(shape, k);
    const name = known || PLAIN_NAME.test(k) ? (where ? `${where}.${k}` : k) : `a key in ${where || "the file"} whose name isn't a plain word`;
    if (known) walk(shape[k], v, name, [...at, k], out);
    else {
      const like = nearest(k, Object.keys(shape));
      const first = like !== null && (FIRST.has(like) || at.at(-1) === "audience");
      out.push({ what: name, at: [...at, k], ...(like ? { like } : {}), ...(first ? { first } : {}) });
    }
  }
}

// `file`: config.yaml's own values, brought up to this version's shape. A key
// a migration takes out on purpose is gone from that already.
export function unknownKeys(file: unknown): UnknownKey[] {
  const out: UnknownKey[] = [];
  walk(configReadSchema, file, "", [], out);
  return out;
}
