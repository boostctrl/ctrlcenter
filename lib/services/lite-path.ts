// Reading values out of a JSON reply for the integration definitions
// (#755). A small JSONPath subset, a step up from lib/json-query.ts's: as well
// as `.name`, `[0]` and `["name"]`, it takes `[-1]` (the last item) and `*`
// (every item of a list, every value of an object) and `[*]` (every item of
// what has to be a list), so a path can read several values: `$.items[*].status`, `$.summary.*.temp`,
// `$.heartbeatList.*[-1].status`. Pure.

import { evaluateJsonQuery, parseJsonQuery, type JsonQuery } from "../json-query";

export type PathStep = string | number | "*" | "[*]";
const EVERY = "*";
const EVERY_ITEM = "[*]";

export function parseLitePath(source: string): PathStep[] | { error: string } {
  const src = source.trim();
  if (!src.startsWith("$")) return { error: "Start the path with $" };
  const steps: PathStep[] = [];
  let i = 1;
  while (i < src.length) {
    const rest = src.slice(i);
    let m: RegExpExecArray | null;
    if ((m = /^\.\*/.exec(rest))) {
      steps.push(EVERY);
    } else if ((m = /^\[\s*\*\s*\]/.exec(rest))) {
      steps.push(EVERY_ITEM);
    } else if ((m = /^\.([A-Za-z0-9_$-]+)/.exec(rest))) {
      steps.push(m[1]);
    } else if ((m = /^\[\s*(-?\d+)\s*\]/.exec(rest))) {
      steps.push(Number(m[1]));
    } else if ((m = /^\[\s*(["'])((?:\\.|(?!\1).)*)\1\s*\]/.exec(rest))) {
      steps.push(m[2].replace(/\\(.)/g, "$1"));
    } else {
      return { error: `Can't read the path at position ${i + 1}` };
    }
    i += m[0].length;
  }
  return steps;
}

// Every value the path reaches. A path without `*` reaches at most one.
export function readPath(data: unknown, steps: readonly PathStep[]): unknown[] {
  let current: unknown[] = [data];
  for (const step of steps) {
    const next: unknown[] = [];
    for (const node of current) {
      if (node === null || typeof node !== "object") continue;
      if (step === EVERY_ITEM) {
        if (Array.isArray(node)) next.push(...node);
      } else if (step === EVERY) {
        next.push(...(Array.isArray(node) ? node : Object.values(node)));
      } else if (typeof step === "number") {
        if (!Array.isArray(node)) continue;
        const at = step < 0 ? node.length + step : step;
        if (at >= 0 && at < node.length) next.push(node[at]);
      } else if (Object.hasOwn(node, step)) {
        next.push((node as Record<string, unknown>)[step]);
      }
    }
    current = next;
  }
  return current;
}

// Whether a path counts the items of something that isn't a list: an error's
// object where the list should be. Emby's sessions, come back as one, read
// "0 streams" beside a green dot (#1136). Nothing there, or null, is an
// empty list, as some services write one.
export function readsNoList(data: unknown, steps: readonly PathStep[]): boolean {
  return steps.some(
    (step, i) => step === EVERY_ITEM && readPath(data, steps.slice(0, i)).some((node) => node !== null && node !== undefined && !Array.isArray(node))
  );
}

export const hasWildcard = (steps: readonly PathStep[]) => steps.includes(EVERY) || steps.includes(EVERY_ITEM);

// A test written as an operator and a value (`> 0`, `== "error"`), parsed
// once into lib/json-query's comparison on the value itself; or `& 3`, any
// of those bits set (a status made of flags); or `in ["a", "b"]`, one of
// several (#1081), which is a definition's own: `==` is the API widget's
// too, and means there what it always has; `not in` them, none of those. A
// `.path` before it tests
// that path inside the value (`.device.archived != true`, for `where`),
// an item of a list in it included (`.results[-1].success == false`).
export type Test = { sub: PathStep[] | null } & ({ kind: "compare"; query: JsonQuery } | { kind: "mask"; bits: number } | { kind: "in"; values: (string | number)[]; not?: true } | { kind: "has"; word: string });

export const INSIDE = /^(?:\.[A-Za-z0-9_$-]+|\["[^"\\]+"\])(?:\.[A-Za-z0-9_$-]+|\[-?\d+\]|\["[^"\\]+"\])*/;
export function parseTest(source: string): Test | { error: string } {
  let rest = source.trim();
  let sub: PathStep[] | null = null;
  const at = INSIDE.exec(rest);
  if (at) {
    const steps = parseLitePath(`$${at[0]}`);
    if ("error" in steps) return steps;
    sub = steps;
    rest = rest.slice(at[0].length).trim();
  }
  const mask = /^&\s*(\d+)$/.exec(rest);
  if (mask) return { sub, kind: "mask", bits: Number(mask[1]) };
  const list = /^(not\s+)?in\s*(\[.*\])$/.exec(rest);
  if (list) {
    const values = jsonList(list[2]);
    return values ? { sub, kind: "in", values, ...(list[1] ? { not: true as const } : {}) } : { error: 'Say what it can be: in ["a", "b"]' };
  }
  const word = /^has\s*"([^"\s]+)"$/.exec(rest);
  if (word) return { sub, kind: "has", word: word[1] };
  const q = parseJsonQuery(`$ ${rest}`);
  if ("error" in q) return q;
  if (q.op === null) return { error: "A test needs an operator" };
  return { sub, kind: "compare", query: q };
}

function jsonList(source: string): (string | number)[] | null {
  try {
    const values: unknown = JSON.parse(source);
    return Array.isArray(values) && values.length > 0 && values.every((v) => typeof v === "string" || typeof v === "number") ? values : null;
  } catch {
    return null;
  }
}

export function passes(test: Test, value: unknown): boolean {
  let v = value;
  if (test.sub) {
    const found = readPath(value, test.sub);
    // Without the path, only "isn't" holds, and not of null, which nothing
    // there is as good as: an Emby session with nothing playing has no
    // NowPlayingItem at all, and was counted as if it had one.
    if (found.length === 0) return test.kind === "in" ? test.not === true : test.kind === "compare" && test.query.op === "!=" && test.query.value !== null;
    v = found[0];
  }
  if (test.kind === "mask") {
    const n = asNumber(v);
    return n !== null && Number.isInteger(n) && (n & test.bits) !== 0;
  }
  if (test.kind === "in") return (test.values as unknown[]).includes(v) !== (test.not === true);
  if (test.kind === "has") return typeof v === "string" && v.trim().split(/\s+/).includes(test.word);
  return evaluateJsonQuery(test.query, v);
}

export const asNumber = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) return Number(v);
  return null;
};

export type Reduce = "count" | "sum" | "max" | "min" | "first";

// One value from what a path reached: undefined when there's nothing to say
// (the path reached nothing, and the reading isn't a count). With several
// tests, a value is kept when it passes every one.
export function reduceValues(values: unknown[], reduce: Reduce | undefined, where: Test | readonly Test[] | null): unknown {
  const tests = where === null ? [] : Array.isArray(where) ? where : [where as Test];
  const kept = tests.length > 0 ? values.filter((v) => tests.every((t) => passes(t, v))) : values;
  switch (reduce) {
    case "count":
      return kept.length;
    case "sum":
    case "max":
    case "min": {
      const nums = kept.map(asNumber).filter((n): n is number => n !== null);
      if (nums.length === 0) return undefined;
      if (reduce === "sum") return nums.reduce((a, b) => a + b, 0);
      return reduce === "max" ? Math.max(...nums) : Math.min(...nums);
    }
    default:
      return kept[0];
  }
}
