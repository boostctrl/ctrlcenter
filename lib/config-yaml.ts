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
  isMap,
  isNode,
  isScalar,
  isSeq,
  parseDocument,
  visit,
  type Document,
  type YAMLMap,
  type YAMLSeq,
} from "yaml";

type Node = ReturnType<Document["createNode"]> | unknown;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const keyOf = (key: unknown): string =>
  isScalar(key) ? String(key.value) : String(key);

const idOf = (v: unknown): string | undefined =>
  isPlainObject(v) && typeof v.id === "string" ? v.id : undefined;

const NONE: ReadonlySet<number> = new Set();

// What a list's records are matched by: `id`, or `key` where none has an id
// and each has a key of its own, as the themes do (#890), so a theme with a
// mistake in it is kept at a save as an app is.
function identity(old: unknown[], value: unknown[], prev: unknown[]): "id" | "key" {
  const records = [...old.map((n) => (isMap(n) ? n.toJSON() : n)), ...value, ...prev].filter(isPlainObject);
  if (records.length === 0 || records.some((r) => r.id !== undefined)) return "id";
  const keys = (list: unknown[]) => list.filter(isPlainObject).map((r) => r.key);
  const distinct = (ks: unknown[]) => ks.every((k) => typeof k === "string" && k !== "") && new Set(ks).size === ks.length;
  return distinct(keys(value)) && distinct(keys(prev)) ? "key" : "id";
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
  const base = parseDocument(raw);
  let whole: string | undefined;
  seqs(base).forEach((seq, s) => {
    const field = seq.items.some((n) => isMap(n) && n.get("id") !== undefined) ? "id" : "key";
    const ids = seq.items.map((n) => (isMap(n) ? n.get(field) : undefined));
    const marked = new Map<string, number[]>();
    seq.items.forEach((item, i) => {
      const id = ids[i];
      if (typeof id !== "string" || ids.indexOf(id) === ids.lastIndexOf(id) || !isMap(item) || !item.range) return;
      whole ??= JSON.stringify(read(raw));
      const without = parseDocument(raw);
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
  unread: ReadonlySet<number> = NONE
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
    // Drop keys the new config no longer has (the schema stripped them, or
    // the mutation removed them) — the same result a full dump gave.
    for (const pair of [...node.items]) {
      const k = keyOf(pair.key);
      if (isNode(pair.value) && pair.value.range && unread.has(pair.value.range[0])) continue;
      if (!Object.hasOwn(value, k) || value[k] === undefined) node.delete(pair.key);
    }
    const before = isPlainObject(prev) ? prev : undefined;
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
    // themes, by their key (#890); anything else matches by position.
    const prevList = Array.isArray(prev) ? prev : [];
    const field = identity(old, value, prevList);
    const idOf = (v: unknown): string | undefined =>
      isPlainObject(v) && typeof v[field] === "string" ? (v[field] as string) : undefined;
    const nodeId = (item: unknown): unknown => (isMap(item) ? item.get(field) : undefined);
    // A row the read left out though its id is used, by a valid row that
    // shares it (#890), is never the one an edit of that id lands on.
    const leftOut = (item: unknown): boolean => isMap(item) && item.range != null && unread.has(item.range[0]);
    const byId = new Map<string, Node>();
    for (const item of old) {
      const id = nodeId(item);
      if (typeof id === "string" && !leftOut(item)) byId.set(id, item);
    }
    const prevById = new Map(prevList.flatMap((p) => (idOf(p) ? [[idOf(p)!, p]] : [])));
    // A list of plain strings (ids, addresses) by what each says, so taking
    // one out leaves the others' comments beside them (#1148); one that isn't
    // in the file takes the place of one that's going, as an edited line does.
    const says = (item: unknown): string | undefined => (isScalar(item) && typeof item.value === "string" ? item.value : undefined);
    const plain =
      value.every((v) => typeof v === "string") && new Set(value).size === value.length && new Set(old.map(says)).size === old.length
        ? new Map(old.flatMap((item) => (says(item) !== undefined ? [[says(item)!, item]] : [])))
        : null;
    const placeOf = (v: unknown, i: number): Node | undefined => {
      const own = plain?.get(v as string);
      return own ?? (plain && value.includes(says(old[i])) ? undefined : old[i]);
    };
    const items = value.map((v, i) => {
      const id = idOf(v);
      const at = id !== undefined ? byId.get(id) : placeOf(v, i);
      const was = id !== undefined ? prevById.get(id) : prevList[i];
      // Matched by position, `was` needn't be what `at` read as (a read
      // that drops or merges items shifts the rest), so nothing is kept
      // there on the strength of it.
      if (at === undefined) return doc.createNode(prune ? (pruned([v]) as unknown[])[0] : v);
      return apply(doc, at, v, was, keep && id !== undefined, prune, unread);
    });
    if (keep && Array.isArray(prev)) {
      // A row the read left out (#885) — one with a mistake in it, so the
      // app never saw it and the edit can't have removed it — stays in the
      // file where it was, after the row it followed. Only in lists of
      // records with ids, where "the app saw it" can be told; and not a row
      // whose id the edit itself now uses (it was replaced).
      const keyed = [...prevList, ...value].some((v) => idOf(v) !== undefined) || byId.size > 0;
      const seen = new Set([...prevById.keys(), ...value.flatMap((v) => idOf(v) ?? [])]);
      if (keyed) {
        let after: unknown = null;
        for (const item of old) {
          // A list of records holds only mappings, so anything else in it
          // (`- oops`) couldn't be read either.
          const id = nodeId(item);
          const notRead = typeof id !== "string" || !seen.has(id) || leftOut(item);
          if (!notRead) {
            if (items.includes(item)) after = item;
            continue;
          }
          items.splice(after === null ? 0 : items.indexOf(after) + 1, 0, item);
          after = item;
        }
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
// isn't a plain read of `raw` (a shape migration's). `unreadAt` is where the
// file holds a value the read goes without, which nothing in `prev` tells
// from a key the app doesn't have (#1286).
export function updateYamlText(
  raw: string,
  value: unknown,
  read: (text: string) => unknown,
  prev?: unknown,
  { keepUnread = false, unreadAt = [] }: { keepUnread?: boolean; unreadAt?: (string | number)[][] } = {}
): string | null {
  try {
    const first = parseDocument(raw);
    if (first.errors.length > 0 || hasAliasesOrMerges(first)) return null;
    const keep = keepUnread && prev !== undefined;
    // By where each starts in the text, the rows left out and these alike.
    const starts = unreadAt.flatMap((path) => {
      const node = first.getIn(path, true);
      return isNode(node) && node.range ? [node.range[0]] : [];
    });
    const unread = keep ? new Set([...unreadRepeats(raw, read), ...starts]) : NONE;
    // A new record's empty strings left out first, then, should the file
    // then read differently, written as before.
    for (const prune of [true, false]) {
      const doc = parseDocument(raw);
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
