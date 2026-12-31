// Two people editing one item (#1529): what an open editor does with what was
// changed elsewhere since. The server says which fields both changed
// (lib/item-merge.ts); these put what's stored into the draft around what was
// changed here. Plain functions, tested without a browser.
import { sameField, type Fields, type ItemField } from "@/lib/item-merge";
import { valueText } from "@/lib/same-value";
import { ChangedElsewhere } from "./changedElsewhere";

// A field as the form has it: what it's called there, what of the draft it is,
// and its value in words, `was` being the item as the editor opened on it.
export type FormField<D> = {
  label: string | ((d: D) => string);
  holds: readonly (keyof D)[];
  says: (d: D, was: D) => string;
  // The value is an icon's, to be drawn too.
  icon?: true;
  // Both of two changes to it, where it can hold both (lib/item-merge.ts's).
  join?: (was: D, mine: D, now: D) => Partial<D> | undefined;
};

// What the editor needs to know of an item others can change meanwhile.
export type Shared<T, D> = {
  fields: Fields;
  form: Record<string, FormField<D>>;
  draftOf: (item: T) => D;
  // What's sent of a draft, by the fields' own keys.
  sent: (d: D) => Record<string, unknown>;
};

// The item a draft was made from, and the draft as it was then.
export type Base<T, D> = { item: T; draft: D };

// How a form sends an item's group: by its name.
const asSent = (key: string) => (key === "group" ? "groupName" : key);

const pick = (from: object, keys: readonly PropertyKey[]) => Object.fromEntries(keys.map((k) => [k, (from as Record<PropertyKey, unknown>)[k]]));
const same = <T, D>(s: Shared<T, D>, f: ItemField, a: D, b: D): boolean => {
  const of = (d: D) => valueText(pick(s.sent(d), f.keys.map(asSent)));
  return of(a) === of(b);
};
const holds = <T, D>(s: Shared<T, D>, f: ItemField, from: D) => pick(from as object, s.form[f.id]?.holds ?? []);

// Only what was changed here, to be sent.
export function changesIn<T, D>(s: Shared<T, D>, draft: D, before: D): Record<string, unknown> {
  const was = s.sent(before);
  return Object.fromEntries(Object.entries(s.sent(draft)).filter(([k, v]) => valueText(v) !== valueText(was[k])));
}

// The fields that were changed here.
export const changedHere = <T, D>(s: Shared<T, D>, base: Base<T, D>, draft: D): string[] => s.fields.filter((f) => !same(s, f, draft, base.draft)).map((f) => f.id);

// Refused, after saves nobody heard back from (`sent`): one of them may have been
// stored all the same, and what's there now of it is no change made elsewhere.
// It's what the draft was made from instead.
export function ownSince<T, D>(s: Shared<T, D>, base: Base<T, D>, sent: readonly D[], refused: ChangedElsewhere<T>): { base: Base<T, D>; refused: ChangedElsewhere<T> } {
  const stored = s.draftOf(refused.now);
  const own = s.fields.filter((f) => sent.some((d) => !same(s, f, d, base.draft) && same(s, f, d, stored)));
  if (own.length === 0) return { base, refused };
  const made = { item: { ...(base.item as object) }, draft: { ...(base.draft as object) } };
  for (const f of own) {
    Object.assign(made.item, pick(refused.now as object, f.keys));
    Object.assign(made.draft, holds(s, f, stored));
  }
  const left = refused.fields.filter((id) => !own.some((f) => f.id === id));
  return { base: { item: made.item as T, draft: made.draft as D }, refused: new ChangedElsewhere(left, refused.now) };
}

// The fields to ask about: those a save was refused for, and any changed here
// since that were changed there too, and can't have both.
export function askedAbout<T, D>(s: Shared<T, D>, base: Base<T, D>, draft: D, refused: ChangedElsewhere<T>): string[] {
  const now = s.draftOf(refused.now);
  return s.fields
    .filter((f) => refused.fields.includes(f.id) || (!sameField(f, base.item as object, refused.now as object) && !same(s, f, draft, base.draft) && !same(s, f, draft, now) && !s.form[f.id]?.join?.(base.draft, draft, now)))
    .map((f) => f.id);
}

// Saved: `now` is the item as it's stored, and `sent` the draft that was saved,
// which may have been changed since. A field that was changed elsewhere comes
// into the draft, and one that has both changes now, but for one that was
// changed here meanwhile: that's still made from what it was, so the next save
// asks, or has both.
export function afterSave<T, D>(s: Shared<T, D>, base: Base<T, D>, sent: D, draft: D, now: T): { base: Base<T, D>; draft: D; taken: boolean } {
  const stored = s.draftOf(now);
  let next = draft;
  const made = { item: { ...(now as object) }, draft: { ...(sent as object) } };
  let taken = false;
  for (const f of s.fields) {
    if (sameField(f, base.item as object, now as object)) continue;
    if (!same(s, f, sent, base.draft) && (!s.form[f.id]?.join || same(s, f, sent, stored))) continue;
    if (same(s, f, draft, sent)) {
      next = { ...next, ...holds(s, f, stored) };
      Object.assign(made.draft, holds(s, f, stored));
      taken = true;
    } else {
      Object.assign(made.item, pick(base.item as object, f.keys));
      Object.assign(made.draft, holds(s, f, base.draft));
    }
  }
  return { base: { item: made.item as T, draft: made.draft as D }, draft: next, taken };
}

// Answered: the draft with what's stored now around what was changed here, or
// both in one that can have both, and of the fields asked about, `keep`'s.
export function answered<T, D>(s: Shared<T, D>, base: Base<T, D>, draft: D, now: T, asked: readonly string[], keep: "mine" | "newer"): { base: Base<T, D>; draft: D } {
  const stored = s.draftOf(now);
  let next = draft;
  for (const f of s.fields) {
    const mine = asked.includes(f.id) ? keep === "mine" : !same(s, f, draft, base.draft);
    if (!mine) next = { ...next, ...holds(s, f, stored) };
    else if (!asked.includes(f.id) && !sameField(f, base.item as object, now as object)) next = { ...next, ...s.form[f.id]?.join?.(base.draft, draft, stored) };
  }
  return { base: { item: now, draft: stored }, draft: next };
}
