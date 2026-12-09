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
  isScalar,
  isSeq,
  parseDocument,
  visit,
  type Document,
  type YAMLMap,
} from "yaml";

type Node = ReturnType<Document["createNode"]> | unknown;

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const keyOf = (key: unknown): string =>
  isScalar(key) ? String(key.value) : String(key);

const idOf = (v: unknown): string | undefined =>
  isPlainObject(v) && typeof v.id === "string" ? v.id : undefined;

// Write `value` into `node`, reusing it (and its comments) where the shapes
// agree; returns the node to keep at this position. `prev` is what this
// position read as before the edit (undefined when unknown).
function apply(doc: Document, node: Node, value: unknown, prev: unknown, keep: boolean): Node {
  // A value the edit didn't change stays as the file has it (#885). The two
  // differ only when the read couldn't take what's written (a setting out of
  // range reads as its default), and rewriting it as the default would erase
  // what the person wrote without their saying so.
  if (keep && prev !== undefined && isDeepStrictEqual(value, prev)) {
    if (isScalar(node)) return node;
    // Likewise a list or a section that wasn't one (`apps: {}`).
    if (node != null && (Array.isArray(value) ? !isSeq(node) : isPlainObject(value) && !isMap(node))) return node;
  }
  if (isPlainObject(value)) {
    if (!isMap(node)) {
      // Nothing here in the file. With the old value known, write only what
      // differs from it, so untouched defaults stay implicit.
      if (node == null && isPlainObject(prev)) {
        const map = doc.createNode({}) as YAMLMap;
        return apply(doc, map, value, prev, keep);
      }
      return doc.createNode(value);
    }
    // An empty `{}` that gains keys becomes a block map, as a dump writes it.
    if (node.flow && node.items.length === 0 && Object.keys(value).length > 0) node.flow = false;
    // Drop keys the new config no longer has (the schema stripped them, or
    // the mutation removed them) — the same result a full dump gave.
    for (const pair of [...node.items]) {
      const k = keyOf(pair.key);
      if (!Object.hasOwn(value, k) || value[k] === undefined) node.delete(pair.key);
    }
    const before = isPlainObject(prev) ? prev : undefined;
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined) continue;
      const pair = node.items.find((p) => keyOf(p.key) === k);
      if (pair) {
        pair.value = apply(doc, pair.value, v, before?.[k], keep);
      } else if (!before || !isDeepStrictEqual(v, before[k])) {
        // Absent from the file and changed (or nothing to compare with).
        node.add(doc.createPair(k, apply(doc, null, v, before?.[k], keep)));
      }
    }
    return node;
  }
  if (Array.isArray(value)) {
    if (!isSeq(node)) return doc.createNode(value);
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
    // reorder or a delete keeps each surviving item's comments with it;
    // anything else matches by position.
    const byId = new Map<string, Node>();
    for (const item of old) {
      const id = isMap(item) ? item.get("id") : undefined;
      if (typeof id === "string") byId.set(id, item);
    }
    const prevList = Array.isArray(prev) ? prev : [];
    const prevById = new Map(prevList.flatMap((p) => (idOf(p) ? [[idOf(p)!, p]] : [])));
    const items = value.map((v, i) => {
      const id = idOf(v);
      const at = id !== undefined ? byId.get(id) : old[i];
      const was = id !== undefined ? prevById.get(id) : prevList[i];
      // Matched by position, `was` needn't be what `at` read as (a read
      // that drops or merges items shifts the rest), so nothing is kept
      // there on the strength of it.
      return at === undefined ? doc.createNode(v) : apply(doc, at, v, was, keep && id !== undefined);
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
          const id = isMap(item) ? item.get("id") : undefined;
          const unread = typeof id !== "string" || !seen.has(id);
          if (!unread) {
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
// isn't a plain read of `raw` (a shape migration's).
export function updateYamlText(
  raw: string,
  value: unknown,
  read: (text: string) => unknown,
  prev?: unknown,
  { keepUnread = false }: { keepUnread?: boolean } = {}
): string | null {
  try {
    const doc = parseDocument(raw);
    if (doc.errors.length > 0 || hasAliasesOrMerges(doc)) return null;
    doc.contents = apply(doc, doc.contents, value, prev, keepUnread && prev !== undefined) as typeof doc.contents;
    // No folding: a long URL or description stays on its line, as typed.
    const text = doc.toString({ lineWidth: 0 });
    const roundTrip = JSON.parse(JSON.stringify(read(text)));
    return isDeepStrictEqual(roundTrip, JSON.parse(JSON.stringify(value))) ? text : null;
  } catch {
    return null;
  }
}
