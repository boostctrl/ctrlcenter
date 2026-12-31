// Comment-preserving config writes (#279). Every admin save used to
// re-serialize the whole config with js-yaml's dump(), so the first save from
// the UI threw away a hand-edited file's comments, key order and formatting —
// undercutting "edit the YAML or use the admin UI, interchangeably".
//
// Instead, the new config is applied onto the existing file's parsed Document
// (the `yaml` package keeps comments and styles on its nodes): maps are
// updated key by key in their existing order, list items carrying an `id` are
// matched by id (so an app's comment follows it when apps are reordered),
// scalars keep their quoting style, and only what changed is created anew.
// Given the config as it read before the edit, a key the file leaves out
// stays out unless its value changed — so saving one setting doesn't write
// every schema default into a minimal hand-written file.
//
// Reading stays on js-yaml (parseConfigYaml in lib/config/store.ts carries its
// deliberate tolerance rules), so the writer proves itself against the app's
// own read path: the output must read back as exactly the intended config,
// otherwise the caller falls back to a plain dump. So do files this can't safely edit —
// anchors/aliases/merge keys (editing a shared node would change every place
// it's used) or a document that doesn't parse cleanly.
import { isDeepStrictEqual } from "node:util";
import {
  isAlias,
  isMap,
  isNode,
  isScalar,
  isSeq,
  parseDocument,
  visit,
  type Document,
  type ScalarTag,
  type Tags,
  type YAMLMap,
  type YAMLSeq,
} from "yaml";

type Node = ReturnType<Document["createNode"]> | unknown;

// A number nobody changed is written as it was: one too long for a number, or
// an id that reads as one (12e5678), came back as another.
const asWritten = (tags: Tags): Tags =>
  tags.map((t) => {
    if (typeof t === "string" || (t.tag !== "tag:yaml.org,2002:int" && t.tag !== "tag:yaml.org,2002:float")) return t;
    const { resolve, stringify } = t as ScalarTag;
    const still = (source: unknown, value: unknown) => typeof source === "string" && Object.is(resolve(source, () => {}, {}), value);
    return { ...t, stringify: (node, ...rest) => (still(node.source, node.value) ? node.source! : stringify!(node, ...rest)) } as ScalarTag;
  });
const parsed = (raw: string) => parseDocument(raw, { customTags: asWritten });

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export const keyOf = (key: unknown): string =>
  isScalar(key) ? String(key.value) : String(key);

const idOf = (v: unknown): string | undefined =>
  isPlainObject(v) && typeof v.id === "string" ? v.id : undefined;

// What an edit leaves as it is though the read says nothing of it, by where
// each starts in the text: the rows of a list, and the keys of a section.
type Kept = { rows: ReadonlySet<number>; keys: ReadonlySet<number> };
const NONE: Kept = { rows: new Set(), keys: new Set() };

const startOf = (node: unknown): number | undefined => (isNode(node) && node.range ? node.range[0] : undefined);
const isKeptKey = (pair: { key: unknown }, kept: Kept): boolean => kept.keys.has(startOf(pair.key) ?? -1);

// Whether a key kept is anywhere inside `node`.
function holdsKept(node: unknown, kept: Kept): boolean {
  if (kept.keys.size === 0 || !isNode(node)) return false;
  let found = false;
  visit(node, {
    Pair(_, pair) {
      if (!isKeptKey(pair, kept)) return;
      found = true;
      return visit.BREAK;
    },
  });
  return found;
}

// The pair at `path`, by what each key says: a key that isn't text (`404:`)
// is text by the time the read has it.
export function pairAt(doc: Document, path: readonly (string | number)[]) {
  let node: unknown = doc.contents;
  for (const [i, k] of path.entries()) {
    if (isSeq(node)) {
      node = node.items[Number(k)];
      continue;
    }
    const pair = isMap(node) ? node.items.find((p) => keyOf(p.key) === String(k)) : undefined;
    if (!pair || i === path.length - 1) return pair;
    node = pair.value;
  }
  return undefined;
}

// A row of the file as plain values, without the keys the read says nothing of.
function saidBy(node: unknown, kept: Kept): unknown {
  if (!isMap(node)) return isScalar(node) ? node.value : node;
  const row = node.toJSON() as Record<string, unknown>;
  for (const p of node.items) if (isKeptKey(p, kept)) delete row[keyOf(p.key)];
  return row;
}

// How much of what a row said is there in another, of 1.
function alike(was: unknown, now: unknown): number {
  if (!isPlainObject(was) || !isPlainObject(now)) return isDeepStrictEqual(was, now) ? 1 : 0;
  const keys = Object.keys(was);
  return keys.length === 0 ? 0 : keys.filter((k) => isDeepStrictEqual(was[k], now[k])).length / keys.length;
}

// What each row of a list was read as: `prev` in order, or, where the read
// left rows out, by what they say.
function readAs(old: readonly unknown[], prev: readonly unknown[], kept: Kept): Map<unknown, unknown> {
  if (old.length === prev.length) return new Map(old.map((node, i) => [node, prev[i]]));
  const out = new Map<unknown, unknown>();
  const left = [...old];
  for (const was of prev) {
    if (left.length === 0) break;
    const scores = left.map((node) => alike(saidBy(node, kept), was));
    out.set(left.splice(scores.indexOf(Math.max(...scores)), 1)[0], was);
  }
  return out;
}

// What tells the rows of a list without ids apart: a card's place, or a name.
const NAMES = ["widget", "label", "name", "key", "path", "url", "timeZone", "library", "hash"];

// Which of a list's rows each new row is, in a list whose rows have nothing
// to tell them by (a card's fields, a board's places): the rows of `old` hold
// keys the read says nothing of (#1459), which have to stay with the row
// they're in, or go with it. The one that says the same, then the one with the
// same name, or most of what it said; or the one in its place, in a list as
// long as it was, if anything it said is there. A place on a board is its
// card's: never another's. Any other row is a new one, and gets no old one's.
function matchRows(old: unknown[], value: unknown[], kept: Kept): Map<number, unknown> {
  const said = old.map((n) => saidBy(n, kept));
  const tells = (v: unknown) => v !== "" && v !== null && typeof v !== "boolean";
  const pairs = said.flatMap((was, i) =>
    value.flatMap((now, j) => {
      if (!isPlainObject(was) || !isPlainObject(now) || was.widget !== now.widget) return [];
      const same = Object.keys(was).filter((k) => tells(was[k]) && isDeepStrictEqual(was[k], now[k]));
      const [score, named] = [alike(was, now), same.some((k) => NAMES.includes(k))];
      const inPlace = i === j && old.length === value.length;
      return score === 1 || named || score > 0.5 || (inPlace && same.length > 0) ? [{ i, j, score, named }] : [];
    })
  );
  // Of rows as much alike, the one least moved.
  pairs.sort((a, b) => b.score - a.score || Number(b.named) - Number(a.named) || Math.abs(a.i - a.j) - Math.abs(b.i - b.j) || a.i - b.i);
  const out = new Map<number, unknown>();
  const used = new Set<number>();
  for (const { i, j } of pairs) {
    if (used.has(i) || out.has(j)) continue;
    used.add(i);
    out.set(j, old[i]);
  }
  return out;
}

// What a list's records are matched by, where the read has one: `id`, or
// `key` where none has an id and each has a key of its own, as the themes do
// (#890), so a theme with a mistake in it is kept at a save as an app is. An
// id the read says nothing of is a key like any other this version doesn't
// know (#1459).
function identity(value: unknown[], prev: unknown[]): "id" | "key" {
  if ([...value, ...prev].some((r) => idOf(r) !== undefined)) return "id";
  const keys = (list: unknown[]) => list.filter(isPlainObject).map((r) => r.key);
  const distinct = (ks: unknown[]) => ks.every((k) => typeof k === "string" && k !== "") && new Set(ks).size === ks.length;
  return distinct(keys(value)) && distinct(keys(prev)) ? "key" : "id";
}

// The row of the file each record lands on, and what that one read as: the one
// with its id. Of several with that id (a row copied by hand), the one it's the
// same as, else the one most like it.
function matchIds(old: unknown[], value: unknown[], prev: unknown[], nodeId: (n: unknown) => unknown, idOf: (v: unknown) => string | undefined, kept: Kept): Map<number, { at: unknown; was: unknown }> {
  const groups = <T>(list: readonly T[], id: (v: T, i: number) => unknown) => {
    const out = new Map<unknown, T[]>();
    list.forEach((v, i) => {
      const k = id(v, i);
      if (typeof k === "string") out.set(k, [...(out.get(k) ?? []), v]);
    });
    return out;
  };
  const [nodes, were] = [groups(old, nodeId), groups(prev, idOf)];
  const out = new Map<number, { at: unknown; was: unknown }>();
  for (const [id, at] of groups([...value.keys()], (i) => idOf(value[i]))) {
    const [rows, reads] = [nodes.get(id) ?? [], were.get(id) ?? []];
    const left = [...readAs(rows, reads, kept)].map(([node, was]) => ({ at: node, was }));
    // Couldn't be read, and its id is used now: this takes its place.
    if (reads.length === 0 && rows.length > 0) left.push({ at: rows.at(-1), was: undefined });
    const take = (i: number, k: number) => left[k] && out.set(i, left.splice(k, 1)[0]);
    const rest = at.length === 1 && left.length < 2 ? at : at.filter((i) => !take(i, left.findIndex(({ was }) => isDeepStrictEqual(was, value[i]))));
    for (const i of rest) {
      const scores = left.map(({ was }) => alike(was, value[i]));
      take(i, scores.indexOf(Math.max(...scores)));
    }
  }
  return out;
}

// The rows of `raw` the read leaves out though a valid row shares their id
// (#890), by where each starts in the text: a row whose removal leaves the
// read as it was. Only rows whose id (or, in a list matched by key, key) is
// repeated are tried. Of rows alike, each of which could go, the first is
// the one read, so it isn't left out: else a save would write it again
// beside them, one more at every save.
function unreadRepeats(raw: string, read: (text: string) => unknown): Set<number> {
  const out = new Set<number>();
  const seqs = (doc: Document) => {
    const found: YAMLSeq[] = [];
    visit(doc, { Seq: (_, seq) => void found.push(seq) });
    return found;
  };
  const base = parsed(raw);
  let whole: string | undefined;
  seqs(base).forEach((seq, s) => {
    // By `key` too where the rows have ids: those may be unknown here (#1459).
    const of = (field: string) => seq.items.map((n) => (isMap(n) ? n.get(field) : undefined));
    const repeats = (all: unknown[]) => new Set(all.filter((id) => id !== undefined)).size < all.filter((id) => id !== undefined).length;
    const ids = [of("id"), of("key")].find(repeats);
    if (!ids) return;
    const marked = new Map<string, number[]>();
    seq.items.forEach((item, i) => {
      const id = ids[i];
      if (typeof id !== "string" || ids.indexOf(id) === ids.lastIndexOf(id) || !isMap(item) || !item.range) return;
      whole ??= JSON.stringify(read(raw));
      const without = parsed(raw);
      seqs(without)[s].items.splice(i, 1);
      if (JSON.stringify(read(without.toString({ lineWidth: 0 }))) === whole) marked.set(id, [...(marked.get(id) ?? []), i]);
    });
    for (const [id, at] of marked) {
      const all = ids.flatMap((x, i) => (x === id ? [i] : []));
      // Every row of the id could go: they're alike, and the first is read.
      const kept = at.length === all.length ? at.slice(1) : at;
      for (const i of kept) out.add((seq.items[i] as YAMLMap).range![0]);
    }
  });
  return out;
}

// Write `value` into `node`, reusing it (and its comments) where the shapes
// agree; returns the node to keep at this position. `prev` is what this
// position read as before the edit (undefined when unknown).
//
// With `prune`, a record new to a list of records with ids is written
// without its empty strings (#897): an app added in the admin carried
// `keyword: ""`, `jsonQuery: ""` and `pushToken: ""` for a check that uses
// none of them. Each reads as "" when left out; updateYamlText checks that
// and writes them after all when one doesn't.
function apply(
  doc: Document,
  node: Node,
  value: unknown,
  prev: unknown,
  keep: boolean,
  prune: boolean,
  unread: Kept = NONE
): Node {
  // A value the edit didn't change stays as the file has it (#885). The two
  // differ only when the read couldn't take what's written (a setting out of
  // range reads as its default), and rewriting it as the default would erase
  // what the person wrote without their saying so.
  if (keep && prev !== undefined && isDeepStrictEqual(value, prev)) {
    if (isScalar(node)) return node;
    // Likewise a list or a section that wasn't one (`apps: {}`).
    if (node != null && (Array.isArray(value) ? !isSeq(node) : isPlainObject(value) && !isMap(node))) return node;
    // And a list the edit left as it read, whole: a row in it the read left
    // out stays, in lists matched by position too (a status announcement
    // with no id, a card's item that isn't one), which the pass below can't
    // tell from a row removed (#890).
    if (Array.isArray(value) && isSeq(node)) return node;
  }
  if (isPlainObject(value)) {
    if (!isMap(node)) {
      // Nothing here in the file. With the old value known, write only what
      // differs from it, so untouched defaults stay implicit.
      if (node == null && isPlainObject(prev)) {
        const map = doc.createNode({}) as YAMLMap;
        return apply(doc, map, value, prev, keep, prune, unread);
      }
      return doc.createNode(prune ? pruned(value) : value);
    }
    // An empty `{}` that gains keys becomes a block map, as a dump writes it.
    if (node.flow && node.items.length === 0 && Object.keys(value).length > 0) node.flow = false;
    const before = isPlainObject(prev) ? prev : undefined;
    // Drop keys the new config no longer has (the schema stripped them, or
    // the mutation removed them) — the same result a full dump gave. But for
    // those the read said nothing of, which the edit can't have removed: one
    // this version doesn't know (#1459), or a section with nothing else in it.
    node.items = node.items.filter((pair) => {
      const k = keyOf(pair.key);
      if (Object.hasOwn(value, k) && value[k] !== undefined) return true;
      return isKeptKey(pair, unread) || (before !== undefined && before[k] === undefined && holdsKept(pair.value, unread));
    });
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      const pair = node.items.find((p) => keyOf(p.key) === k);
      if (pair) {
        pair.value = apply(doc, pair.value, v, before?.[k], keep, prune, unread);
      } else if (!before || !isDeepStrictEqual(v, before[k])) {
        // Absent from the file and changed (or nothing to compare with).
        node.add(doc.createPair(k, apply(doc, null, v, before?.[k], keep, prune, unread)));
      }
    }
    return node;
  }
  if (Array.isArray(value)) {
    if (!isSeq(node)) return doc.createNode(prune ? pruned(value) : value);
    // Likewise an empty `[]` that gains items.
    if (node.flow && node.items.length === 0 && value.length > 0) node.flow = false;
    const old = node.items;
    // A comment above the first item parses onto the list itself; hand it to
    // that item so it travels with it (same output when nothing moves).
    if (node.commentBefore && old.length > 0 && isMap(old[0]) && !old[0].commentBefore) {
      old[0].commentBefore = node.commentBefore;
      node.commentBefore = undefined;
    }
    // Lists of records with ids (apps, bookmarks, widgets…) match by id, so a
    // reorder or a delete keeps each surviving item's comments with it; the
    // themes, by their key (#890); anything else matches by position. Whether
    // they have one is the read's to say: an id it doesn't know is no name.
    const prevList = Array.isArray(prev) ? prev : [];
    const field = identity(value, prevList);
    const idOf = (v: unknown): string | undefined =>
      isPlainObject(v) && typeof v[field] === "string" ? (v[field] as string) : undefined;
    const named = [...prevList, ...value].some((v) => idOf(v) !== undefined);
    const nodeId = (item: unknown): unknown => (isMap(item) ? item.get(field) : undefined);
    // A row the read left out though its id is used, by a valid row that
    // shares it (#890), is never the one an edit of that id lands on.
    const leftOut = (item: unknown): boolean => isMap(item) && unread.rows.has(startOf(item) ?? -1);
    const byId = named ? matchIds(old.filter((item) => !leftOut(item)), value, prevList, nodeId, idOf, unread) : null;
    // A list of plain strings (ids, addresses) by what each says, so taking
    // one out leaves the others' comments beside them (#1148); one that isn't
    // in the file takes the place of one that's going, as an edited line does.
    const says = (item: unknown): string | undefined => (isScalar(item) && typeof item.value === "string" ? item.value : undefined);
    const plain =
      value.every((v) => typeof v === "string") && new Set(value).size === value.length && new Set(old.map(says)).size === old.length
        ? new Map(old.flatMap((item) => (says(item) !== undefined ? [[says(item)!, item]] : [])))
        : null;
    const rows = !plain && !named && old.some((item) => holdsKept(item, unread)) ? matchRows(old, value, unread) : null;
    const were = rows ? readAs(old, prevList, unread) : null;
    const placeOf = (v: unknown, i: number): { at: Node | undefined; was: unknown } => {
      if (byId && idOf(v) !== undefined) return byId.get(i) ?? { at: undefined, was: undefined };
      if (rows) return { at: rows.get(i), was: were!.get(rows.get(i)) };
      const own = plain?.get(v as string);
      return { at: own ?? (plain && value.includes(says(old[i])) ? undefined : old[i]), was: prevList[i] };
    };
    const items = value.map((v, i) => {
      const { at, was } = placeOf(v, i);
      // Matched by position, `was` needn't be what `at` read as (a read
      // that drops or merges items shifts the rest), so nothing is kept
      // there on the strength of it.
      if (at === undefined) return doc.createNode(prune ? (pruned([v]) as unknown[])[0] : v);
      return apply(doc, at, v, was, keep && idOf(v) !== undefined, prune, unread);
    });
    if (keep && named && Array.isArray(prev)) {
      // A row the read left out (#885) — one with a mistake in it, so the
      // app never saw it and the edit can't have removed it — stays in the
      // file where it was, after the row it followed. Only in lists of
      // records with ids, where "the app saw it" can be told; and not a row
      // whose id the edit itself now uses (it was replaced).
      const seen = new Set([...prevList, ...value].flatMap((v) => idOf(v) ?? []));
      const used = new Set(items);
      let after: unknown = null;
      for (const item of old) {
        if (used.has(item as (typeof items)[number])) {
          after = item;
          continue;
        }
        // A list of records holds only mappings, so anything else in it
        // (`- oops`) couldn't be read either.
        const id = nodeId(item);
        if (typeof id === "string" && seen.has(id) && !leftOut(item)) continue;
        items.splice(after === null ? 0 : items.indexOf(after as (typeof items)[number]) + 1, 0, item);
        after = item;
      }
    }
    node.items = items as typeof node.items;
    return node;
  }
  // A scalar: keep the node (style, comments) when the type is unchanged.
  if (isScalar(node) && (node.value === null ? value === null : typeof node.value === typeof value)) {
    node.value = value;
    return node;
  }
  return doc.createNode(value);
}

function hasAliasesOrMerges(doc: Document): boolean {
  let found = false;
  visit(doc, {
    Alias() {
      found = true;
      return visit.BREAK;
    },
    Pair(_, pair) {
      if (keyOf(pair.key) === "<<") {
        found = true;
        return visit.BREAK;
      }
    },
    Node(_, node) {
      if ("anchor" in node && node.anchor) {
        found = true;
        return visit.BREAK;
      }
    },
  });
  return found;
}

// How each of `paths` shares what's in it with the rest of `raw`: it "holds" an
// anchor used elsewhere (`x-nas: &nas { … }`), it "shares" in some other way (an
// alias in it, or it's only there by a merge), or null where it's by itself.
export function sharing(raw: string, paths: readonly (readonly (string | number)[])[]): ("holds" | "shares" | null)[] {
  // An alias, or something that looks like one: most files have none.
  if (paths.length === 0 || !/(?:^|[\s[{,])\*[^\s,[\]{}]/m.test(raw)) return paths.map(() => null);
  const doc = parsed(raw);
  const within = (node: unknown) => {
    const [anchors, uses] = [new Set<string>(), new Map<string, number>()];
    visit(node as Document, {
      Node(_, n) {
        if (isAlias(n)) uses.set(n.source, (uses.get(n.source) ?? 0) + 1);
        else if (n.anchor) anchors.add(n.anchor);
      },
    });
    return { anchors, uses };
  };
  const all = within(doc).uses;
  if (all.size === 0) return paths.map(() => null);
  return paths.map((path) => {
    const pair = pairAt(doc, path);
    if (!pair) return "shares";
    if (!isNode(pair.value)) return null;
    const { anchors, uses } = within(pair.value);
    if ([...anchors].some((a) => (all.get(a) ?? 0) > (uses.get(a) ?? 0))) return "holds";
    return anchors.size + uses.size > 0 ? "shares" : null;
  });
}

// `raw` (the current file) rewritten to hold `value`, keeping its comments
// and layout; null when that can't be done safely and the caller should dump
// afresh. `read` turns YAML text into what the app would load from it, and
// must give back `value` for the result to be used. `prev` is what `raw`
// read as before the edit; omit it to write every key of `value`.
//
// With `keepUnread` (and `prev`), what the file holds that the read couldn't
// take survives the edit (#885): a row with a mistake in it, in a list of
// records with ids, and a value left as written where it reads as something
// else (a default) and the edit didn't change it. Leave it off when `prev`
// isn't a plain read of `raw` (a shape migration's). `keysAt` is where the
// file holds a key the read says nothing of, to be left there: one whose
// value it goes without (#1286), and one this version doesn't know (#1459).
// It's for the caller to say, as nothing in `prev` tells those from a key
// that's no longer used.
export function updateYamlText(
  raw: string,
  value: unknown,
  read: (text: string) => unknown,
  prev?: unknown,
  { keepUnread = false, keysAt = [] }: { keepUnread?: boolean; keysAt?: (string | number)[][] } = {}
): string | null {
  try {
    const first = parsed(raw);
    if (first.errors.length > 0 || hasAliasesOrMerges(first)) return null;
    const keep = keepUnread && prev !== undefined;
    const unread: Kept =
      prev === undefined
        ? NONE
        : {
            rows: keep ? unreadRepeats(raw, read) : NONE.rows,
            keys: new Set(keysAt.flatMap((path) => startOf(pairAt(first, path)?.key) ?? [])),
          };
    // A new record's empty strings left out first, then, should the file
    // then read differently, written as before.
    for (const prune of [true, false]) {
      const doc = parsed(raw);
      doc.contents = apply(doc, doc.contents, value, prev, keep, prune, unread) as typeof doc.contents;
      // No folding: a long URL or description stays on its line, as typed.
      const text = doc.toString({ lineWidth: 0 });
      const roundTrip = JSON.parse(JSON.stringify(read(text)));
      if (isDeepStrictEqual(roundTrip, JSON.parse(JSON.stringify(value)))) return text;
    }
    return null;
  } catch {
    return null;
  }
}

// `value` with each record in a list of records with ids (at any depth)
// left without its empty strings: what `prune` writes for something new.
function pruned(value: unknown): unknown {
  if (Array.isArray(value))
    return value.map((v) =>
      idOf(v) !== undefined
        ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter(([, x]) => x !== "").map(([k, x]) => [k, pruned(x)]))
        : pruned(v)
    );
  if (isPlainObject(value)) return Object.fromEntries(Object.entries(value).map(([k, x]) => [k, pruned(x)]));
  return value;
}

// `raw` after `edit`, which can take from `from` what it needs, comments and all;
// null where either is a file this can't edit, as above.
export function editYaml(raw: string, from: string, edit: (doc: Document, from: Document) => void): string | null {
  const [doc, src] = [parsed(raw), parsed(from)];
  if (doc.errors.length + src.errors.length > 0 || hasAliasesOrMerges(doc) || hasAliasesOrMerges(src)) return null;
  edit(doc, src);
  return doc.toString({ lineWidth: 0 });
}

// `pair`'s value at `path`, in place of what's there; with none, nothing is.
export function putPair(doc: Document, path: readonly string[], pair: ReturnType<typeof pairAt>): void {
  const has = pairAt(doc, path);
  if (has && pair) has.value = pair.value;
  else if (has) doc.deleteIn(path);
  else if (pair) {
    const parent = path.slice(0, -1);
    if (!isMap(doc.getIn(parent, true))) doc.setIn(parent, doc.createNode({}));
    (doc.getIn(parent, true) as YAMLMap).items.push(pair as YAMLMap["items"][number]);
  }
}

// Whether two texts of config.yaml are the same file, however each is spaced,
// with every piece of text through `open` first; and whether the comments in
// them are.
export function sameYaml(a: string, b: string, open: (v: string) => string): { file: boolean; comments: boolean } {
  const [one, two] = [a, b].map((raw) => {
    const doc = parsed(raw);
    const comments: string[] = [];
    const note = (n: { commentBefore?: string | null; comment?: string | null }) => void comments.push(...[n.commentBefore, n.comment].flatMap((c) => c?.split("\n").map((l) => l.trim()) ?? []));
    note(doc);
    visit(doc, {
      Node(key, node) {
        note(node as { commentBefore?: string });
        if ("spaceBefore" in node) node.spaceBefore = false;
        if (isScalar(node) && key !== "key" && typeof node.value === "string") node.value = open(node.value);
      },
    });
    return { text: doc.errors.length > 0 ? raw : doc.toString({ lineWidth: 0 }), comments: comments.filter(Boolean).sort().join("\n") };
  });
  return { file: one.text === two.text, comments: one.comments === two.comments };
}

// `raw` with each piece of text in it through `fn`, and nothing else changed.
export function mapYamlStrings(raw: string, fn: (v: string) => string): string {
  const doc = parsed(raw);
  if (doc.errors.length > 0) return raw;
  let changed = false;
  visit(doc, {
    Scalar(key, node) {
      if (key === "key" || typeof node.value !== "string") return;
      const next = fn(node.value);
      if (next === node.value) return;
      node.value = next;
      changed = true;
    },
  });
  return changed ? doc.toString({ lineWidth: 0 }) : raw;
}
