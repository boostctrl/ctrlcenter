// What in config.yaml is fine a part at a time and doesn't match up as a whole
// (#1525): a board's row that names a card there isn't, and an id used twice
// for an app, a bookmark or a card. The site goes on as it does: nothing shows
// for the row, both apps or bookmarks show, and one of the cards. The log and
// the admin's Overview say it, and where in the file it is; nothing there is
// changed.
//
// What the read left out isn't here: ./unread.ts says that, and a board that
// names a card with a mistake in it has nothing wrong of its own.
import { appItemSchema, boardSchema, bookmarkItemSchema, layoutSectionSchema, phoneRowSchema, widgetInstanceSchema, type Config } from "../schema";
import { nearest } from "./near";

// `line`: what and where, whole, as the log and the Overview have it. `rows`:
// how many there are of an id. `card`: the one that isn't there. `like`: its id
// is one slip away from another's that the board hasn't, which the line then
// asks about.
export type SameId = { of: "app" | "bookmark" | "widget"; line: string; rows: number };
export type Mismatch = SameId | { of: "card"; card: string; line: string; like?: true };

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const rowsOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const idOf = (row: unknown): unknown => (isPlainObject(row) ? row.id : undefined);
const listed = (n: (number | string)[]): string => `${n.slice(0, -1).join(", ")} and ${n.at(-1)}`;

const LISTS = [
  { of: "app", list: "apps", what: "app", schema: appItemSchema },
  { of: "bookmark", list: "bookmarks", what: "bookmark", schema: bookmarkItemSchema },
  { of: "widget", list: "widgets", what: "card", schema: widgetInstanceSchema },
] as const;

function ofOneId({ of, list, what, schema }: (typeof LISTS)[number], rows: unknown[]): Mismatch[] {
  const at = new Map<string, number[]>();
  rows.forEach((row, i) => {
    const id = idOf(row);
    if (typeof id === "string") at.set(id, [...(at.get(id) ?? []), i]);
  });
  return [...at].flatMap(([id, places]): Mismatch[] => {
    if (places.length < 2) return [];
    // One the read left out isn't there to be mixed up with.
    const read = places.filter((i) => schema.safeParse(rows[i]).success);
    return read.length < 2 ? [] : [{ of, line: `${what} "${id}" is at positions ${listed(read.map((i) => i + 1))} of ${list}`, rows: read.length }];
  });
}

function cardsNotThere(file: Record<string, unknown>, config: Config): Mismatch[] {
  const cards = config.widgets.map((w) => w.id);
  // And those that are there with a mistake, or past what the site holds.
  const written = new Set<unknown>([...cards, ...rowsOf(file.widgets).map(idOf)]);
  // A list that isn't one is said as that, and names nothing.
  if (file.widgets !== undefined && file.widgets !== null && !Array.isArray(file.widgets)) return [];
  // The first board of an id is the one that's read.
  const left = new Set(config.boards.map((b) => b.id));
  return rowsOf(file.boards).flatMap((board): Mismatch[] => {
    const id = boardSchema.safeParse(board).data?.id;
    if (id === undefined || !left.delete(id)) return [];
    const layout = (board as { layout?: unknown }).layout;
    if (!isPlainObject(layout)) return [];
    const named = { sections: rowsOf(layout.sections), phone: rowsOf(layout.phone) };
    const cardOf = (row: unknown, schema: typeof layoutSectionSchema | typeof phoneRowSchema) => schema.safeParse(row).data?.widget;
    // Each card once, with every place that names it: a phone's list has it too,
    // and was only told of once the other was mended.
    const missing = new Map<string, { at: string[]; like: string | null }>();
    for (const list of ["sections", "phone"] as const) {
      const here = named[list].map((row) => cardOf(row, list === "sections" ? layoutSectionSchema : phoneRowSchema));
      here.forEach((card, i) => {
        if (card === undefined || written.has(card)) return;
        const m = missing.get(card) ?? { at: [], like: null };
        m.at.push(`position ${i + 1} of layout.${list}`);
        m.like ??= nearest(card, cards.filter((c) => !here.includes(c)));
        missing.set(card, m);
      });
    }
    return [...missing].map(([card, { at, like }]): Mismatch => ({
      of: "card",
      card,
      line: `board "${id}" names a card "${card}", at ${at.length > 1 ? listed(at) : at[0]}${like ? `: did you mean ${like}?` : ""}`,
      ...(like ? { like: true as const } : {}),
    }));
  });
}

// `file`: config.yaml's own values, brought up to this version's shape.
// `config`: what was read from it.
export function mismatches(file: unknown, config: Config): Mismatch[] {
  return isPlainObject(file) ? [...LISTS.flatMap((l) => ofOneId(l, rowsOf(file[l.list]))), ...cardsNotThere(file, config)] : [];
}
