// The text of a dated copy, with today's in place of what stays as it is now
// whatever the copy says (#1413). What this version reads is settled in the
// config itself (./going-back.ts); this is for what it can't: a key a newer
// version keeps there, a row with a mistake in it. Once a version that can read
// one runs here, nothing old may let anyone in by it.
import { isDeepStrictEqual } from "node:util";
import { isMap, isScalar, isSeq, type YAMLMap } from "yaml";
import { z } from "zod";
import { editYaml, keyOf, pairAt, putPair } from "../config-yaml";
import { appItemSchema, integrationSchema, webhooksSchema } from "../schema";

// Kept whole.
const STAYS = [["auth"], ["fonts"], ["settings", "signIn"], ["settings", "mcp"], ["settings", "media", "who"], ["settings", "setupComplete"], ["settings", "setupStep"]];
// Kept in each row, as the row of the same id has it now.
const OF_ROWS = [
  { list: "integrations", key: "webhook", item: integrationSchema },
  { list: "apps", key: "pushToken", item: appItemSchema },
] as const;

type Pair = YAMLMap["items"][number];
const pairOf = (map: unknown, key: string): Pair | undefined => (isMap(map) ? map.items.find((p) => keyOf(p.key) === key) : undefined);
const valueOf = (map: YAMLMap, key: string): unknown => (map.toJSON() as Record<string, unknown>)[key];

function put(map: YAMLMap, key: string, pair: Pair | undefined): void {
  const has = pairOf(map, key);
  if (has && pair) has.value = pair.value;
  else if (has) map.items.splice(map.items.indexOf(has), 1);
  else if (pair) map.items.push(pair);
}

// In a section this version knows, today's of what it can't read there; the
// rest is the config's to say.
function settle(schema: z.ZodType, map: YAMLMap, today: unknown): void {
  let s = schema;
  while (s instanceof z.ZodDefault || s instanceof z.ZodCatch || s instanceof z.ZodOptional) s = s.unwrap() as z.ZodType;
  const shape = s instanceof z.ZodObject ? (s.shape as Record<string, z.ZodType>) : {};
  const readable = (from: YAMLMap, key: string) => Object.hasOwn(shape, key) && shape[key].safeParse(valueOf(from, key)).success;
  for (const key of map.items.map((p) => keyOf(p.key))) {
    const mine = pairOf(today, key);
    if (!readable(map, key)) put(map, key, mine);
    else if (isMap(pairOf(map, key)?.value)) settle(shape[key], pairOf(map, key)!.value as YAMLMap, mine?.value);
  }
  if (isMap(today)) for (const p of today.items) if (!pairOf(map, keyOf(p.key)) && !readable(today, keyOf(p.key))) map.items.push(p);
}

// `then` and `here` in the same shape, this version's; null where one can't be
// edited (lib/config-yaml.ts). `lost`: the rows this version can't read that
// come back without something, by id. `out`: what doesn't come back at all, as
// it isn't a list, a section or a row where one belongs.
export function withWhatStays(then: string, here: string): { text: string; lost: string[]; out: string[] } | null {
  const lost = new Set<string>();
  const out = new Set<string>();
  const text = editYaml(then, here, (doc, today) => {
    for (const path of STAYS) putPair(doc, path, pairAt(today, path));
    const mayBe = (path: string[], kind: (v: unknown) => boolean) => {
      const has = pairAt(doc, path);
      if (!has || kind(has.value)) return;
      if (!isScalar(has.value) || has.value.value !== null) out.add(path.join("."));
      putPair(doc, path, pairAt(today, path));
    };
    mayBe(["settings", "webhooks"], isMap);
    const webhooks = pairAt(doc, ["settings", "webhooks"])?.value;
    if (isMap(webhooks)) settle(webhooksSchema, webhooks, pairAt(today, ["settings", "webhooks"])?.value);
    for (const { list, key, item } of OF_ROWS) {
      mayBe([list], isSeq);
      const all = pairAt(doc, [list])?.value;
      if (isSeq(all) && !all.items.every((r) => isMap(r))) {
        all.items = all.items.filter((r) => isMap(r));
        out.add(`an entry in ${list}`);
      }
      const rows = (from: typeof doc): YAMLMap[] => {
        const value = pairAt(from, [list])?.value;
        return isSeq(value) ? value.items.filter((r) => isMap(r)) : [];
      };
      const current = rows(today);
      const seen = new Set<unknown>();
      for (const row of rows(doc)) {
        const id = row.get("id");
        // The read has the first of an id alone, of integrations.
        const again = list === "integrations" && seen.has(id);
        seen.add(id);
        const now = again ? undefined : current.find((r) => id !== undefined && r.get("id") === id);
        const has = pairOf(row, key);
        if (!again && item.safeParse(row.toJSON()).success) {
          if (isMap(has?.value)) settle((item.shape as Record<string, z.ZodType>)[key], has.value, pairOf(now, key)?.value);
          continue;
        }
        const mine = pairOf(now, key);
        put(row, key, mine);
        // On with today's yes alone, for a service that's all as it is now: how
        // it's reached could be in a key this version doesn't know.
        const acts = pairOf(row, "allowActions") !== undefined && valueOf(row, "allowActions") !== false;
        const rest = (map: YAMLMap) => ({ ...(map.toJSON() as object), [key]: undefined });
        const still = now !== undefined && isDeepStrictEqual(rest(now), rest(row));
        if (acts && !still) put(row, "allowActions", undefined);
        if ((has && !mine) || (acts && !still)) lost.add(typeof id === "string" && id ? id : `one of the ${list}`);
      }
    }
  });
  return text === null ? null : { text, lost: [...lost], out: [...out] };
}
