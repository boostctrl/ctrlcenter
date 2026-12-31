// What in config.yaml is fine a part at a time and doesn't match up as a whole
// (#1525): a board's row that names a card there isn't, and an app id used
// twice. The site goes on as it does: nothing shows for the row, and both
// apps show. The log and the admin's Overview say it, and where in the file it
// is; nothing there is changed.
//
// What the read left out isn't here: ./unread.ts says that, and a board that
// names a card with a mistake in it has nothing wrong of its own.
import { appItemSchema, boardSchema, layoutSectionSchema, phoneRowSchema, type Config } from "../schema";
import { nearest } from "./near";

// `line`: what and where, whole, as the log and the Overview have it. `rows`:
// how many there are of an app's id. `like`: a card's id is one slip away
// from another's that the board hasn't, which the line then asks about.
export type Mismatch = { of: "app"; line: string; rows: number } | { of: "card"; line: string; like?: true };

const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const rowsOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const idOf = (row: unknown): unknown => (isPlainObject(row) ? row.id : undefined);
const listed = (n: number[]): string => `${n.slice(0, -1).join(", ")} and ${n.at(-1)}`;

function appsOfOneId(rows: unknown[]): Mismatch[] {
  const at = new Map<string, number[]>();
  rows.forEach((row, i) => {
    const id = idOf(row);
    if (typeof id === "string") at.set(id, [...(at.get(id) ?? []), i]);
  });
  return [...at].flatMap(([id, places]): Mismatch[] => {
    if (places.length < 2) return [];
    // One the read left out isn't an app.
    const read = places.filter((i) => appItemSchema.safeParse(rows[i]).success);
    return read.length < 2 ? [] : [{ of: "app", line: `app "${id}" is at positions ${listed(read.map((i) => i + 1))} of apps`, rows: read.length }];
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
    const onIt = new Set(named.sections.map((row) => cardOf(row, layoutSectionSchema)));
    const said = new Set<string>();
    return (["sections", "phone"] as const).flatMap((list) =>
      named[list].flatMap((row, i): Mismatch[] => {
        const card = cardOf(row, list === "sections" ? layoutSectionSchema : phoneRowSchema);
        // Once for each card, though a phone's list names it too.
        if (card === undefined || written.has(card) || said.has(card)) return [];
        said.add(card);
        const like = nearest(card, cards.filter((c) => !onIt.has(c)));
        return [{ of: "card", line: `board "${id}" names a card "${card}", at position ${i + 1} of layout.${list}${like ? `: did you mean ${like}?` : ""}`, ...(like ? { like: true as const } : {}) }];
      })
    );
  });
}

// `file`: config.yaml's own values, brought up to this version's shape.
// `config`: what was read from it.
export function mismatches(file: unknown, config: Config): Mismatch[] {
  return isPlainObject(file) ? [...appsOfOneId(rowsOf(file.apps)), ...cardsNotThere(file, config)] : [];
}
