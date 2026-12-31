// Two people changing one app, bookmark or integration (#1529): what was
// changed here and what elsewhere since the editor was opened, a field at a
// time. Pure, for the server, which decides under the lock it writes under,
// and for the editor, which shows it.
import { appItemSchema, bookmarkItemSchema } from "./schema/apps-bookmarks";
import { cleanTags, MAX_TAGS } from "./schema/groups";
import { SECRET_PLACEHOLDER } from "./schema/meta";
import { integrationSchema, type KeyMarks, type MarkedIntegration } from "./schema/integrations";
import { alertAfterMinutes, alertOverCount } from "./services/ids";
import { valueText } from "./same-value";
import type { Audience } from "./schema/audience";

// What's compared as a whole: one field, or several that only mean something
// together. `means`: what they come to, where two ways of writing it are the
// same, or one of them says nothing while another is set. `join`: both of two
// changes to it, or undefined where it can't hold both.
export type ItemField = { id: string; keys: readonly string[]; means?: (item: Record<string, unknown>) => unknown; join?: (was: Item, mine: Item, now: Item) => Item | undefined };
export type Fields = readonly ItemField[];
type Item = Record<string, unknown>;

// Tags are in no order, and each is a change of its own: those stored, without
// the ones taken off here and with the ones put on. Not where that's too many.
export function joinTags(was: readonly string[], mine: readonly string[], now: readonly string[]): string[] | undefined {
  const both = [...now.filter((t) => mine.includes(t) || !was.includes(t)), ...mine.filter((t) => !was.includes(t))];
  return new Set(both.map((t) => t.toLowerCase())).size > MAX_TAGS ? undefined : cleanTags(both);
}

// Whichever order a list is in.
const anyOrder = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(valueText).sort() : typeof v === "object" && v !== null ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, anyOrder(x)])) : v;

// Every key of the schema is a field of its own but for those named here, so
// one that's new is compared too.
function fieldsOf(keys: string[], together: ItemField[], not: string[]): Fields {
  const taken = new Set([...not, ...together.flatMap((f) => f.keys)]);
  return [...keys.filter((k) => !taken.has(k)).map((k) => ({ id: k, keys: [k] })), ...together];
}

// Who sees it is one choice: half of each person's would be a third that
// nobody made. The people picked say nothing of one everybody sees.
const WHO: ItemField = {
  id: "who",
  keys: ["private", "audience"],
  means: (i) => {
    const { members, ...people } = (i.audience ?? {}) as Audience;
    return i.private === true && ["private", members === true, anyOrder(people)];
  },
};

export const APP_FIELDS = fieldsOf(
  Object.keys(appItemSchema.shape),
  [
    WHO,
    {
      id: "tags",
      keys: ["tags"],
      means: (i) => anyOrder(i.tags),
      join: (...items) => {
        const [was, mine, now] = items.map((i) => (i.tags ?? []) as string[]);
        const tags = joinTags(was, mine, now);
        return tags && { tags };
      },
    },
    // How it's checked: a keyword is nothing without the check that looks for
    // it, nor a port.
    { id: "check", keys: ["checkType", "expectStatus", "keyword", "jsonQuery", "dnsName", "port"] },
    // An integration's figures, and who gets them: who may see Plex's isn't
    // who may see the router's.
    { id: "figures", keys: ["integration", "figures", "figuresFor"], means: (i) => [i.integration, i.figures, i.figuresFor === "admin" ? undefined : i.figuresFor] },
  ],
  ["id", "pushToken"]
);

export const BOOKMARK_FIELDS = fieldsOf(Object.keys(bookmarkItemSchema.shape), [WHO], ["id"]);

// An integration is compared as the admin's page has it, with a placeholder for
// each stored credential. Only the mark beside one says whether it's the one it
// was, and one typed in is never the stored one, whatever it says.
const kept = (value: string | undefined, mark: string | undefined): unknown => (value === SECRET_PLACEHOLDER ? { stored: mark } : value);
const marked = (fn: (i: MarkedIntegration, marks: KeyMarks) => unknown) => (item: Record<string, unknown>) => {
  const i = item as MarkedIntegration;
  return fn(i, i.marks ?? {});
};

export const INTEGRATION_FIELDS = fieldsOf(
  Object.keys(integrationSchema.shape),
  [
    // Which certificates pass unchecked is a choice about one address.
    { id: "address", keys: ["url", "allowInsecureTls"] },
    // A key or password goes with its user.
    {
      id: "signIn",
      keys: ["username", "password", "apiKey"],
      means: marked((i, marks) => [i.username, kept(i.password, marks.password), kept(i.apiKey, marks.apiKey)]),
    },
    {
      id: "alerts",
      keys: ["alertOn", "alertAfter", "alertOver"],
      means: marked((i) => [...(i.alertOn ?? [])].sort().map((id) => [id, alertAfterMinutes(i, id), alertOverCount(i, id)])),
    },
    { id: "offlineAllowed", keys: ["offlineAllowed"], means: (i) => i.offlineAllowed || undefined },
    { id: "webhook", keys: ["webhook"], means: marked((i, marks) => i.webhook && { ...i.webhook, token: kept(i.webhook.token, marks.webhook) }) },
  ],
  ["id"]
);

// Nothing, however it's written: left out, null, "" or an empty list. A form
// sends one where the file has another.
function bare(v: unknown): unknown {
  if (v === null || v === "") return undefined;
  if (Array.isArray(v)) return v.length > 0 ? v.map((x) => bare(x) ?? null) : undefined;
  if (typeof v !== "object") return v;
  const kept = Object.entries(v).flatMap(([k, x]) => (bare(x) === undefined ? [] : [[k, bare(x)]]));
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

const written = (f: ItemField, i: Item) => valueText(bare(f.keys.map((k) => i[k])));
const meant = (f: ItemField, i: Item) => (f.means ? valueText(bare(f.means(i))) : written(f, i));

export const sameField = (f: ItemField, a: object, b: object): boolean => meant(f, a as Item) === meant(f, b as Item);

// `was`: the item as the editor opened on it, `mine` with what was changed
// there, and `now` as it's stored. By field: changed `here` alone, or to what's
// stored now, or that has room for both; changed `elsewhere`; and changed in
// both, to `both` keep.
export function whoChanged(fields: Fields, was: object, mine: object, now: object): { here: string[]; elsewhere: string[]; both: string[] } {
  const out = { here: [] as string[], elsewhere: [] as string[], both: [] as string[] };
  for (const f of fields) {
    const theirs = !sameField(f, was, now);
    if (theirs) out.elsewhere.push(f.id);
    if (written(f, was as Item) === written(f, mine as Item)) continue;
    if (!theirs || sameField(f, mine, now)) out.here.push(f.id);
    // Written another way, and no other than it was.
    else if (!sameField(f, was, mine)) (f.join?.(was as Item, mine as Item, now as Item) ? out.here : out.both).push(f.id);
  }
  return out;
}
