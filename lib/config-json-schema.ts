// The JSON schema of config.yaml (#1422), for an editor to complete the file
// and mark its mistakes, made from the schemas that read it, so it can't say
// anything else. The documentation site publishes it with each release
// (site/scripts/generate.mjs); nothing in the app uses it.
//
// It says how the file is written, not what reading makes of it:
// - A key is required only where the read goes without the whole entry when
//   it's missing, which is asked of the schema itself, key by key.
// - A value the read replaces with a default ("glas" for a design) is a
//   mistake here, as it is on the admin's Overview. So is a key it doesn't
//   know.
// - A section or a list left blank is fine where it reads as one left out, or
//   as an empty one.
//
// What a function checks, zod can't put in words: the field says it beside
// itself (writtenAs, lib/schema/shared.ts). One that doesn't is a problem
// here, by its path, and configJsonSchema throws.
import { z } from "zod";
import { describe } from "./config-words";
import { configReadSchema } from "./schema";
import { secretFields } from "./schema/meta";
import { lenientItems, writtenAs, type JsonSchema } from "./schema/shared";

// Where the site serves it (site/scripts/generate.mjs writes it there).
export const CONFIG_SCHEMA_URL = "https://boostctrl.github.io/ctrlcenter/config.schema.json";

type Problem = { at: string; why: string };

// The kinds zod says in full by itself, but for the rules that are functions.
const LEAVES = new Set(["string", "number", "boolean", "enum", "literal", "null"]);

// A schema and each it wraps, outermost first.
function layers(schema: z.ZodType): z.ZodType[] {
  const out = [schema];
  let s = schema;
  while (s instanceof z.ZodDefault || s instanceof z.ZodCatch || s instanceof z.ZodOptional) out.push((s = s.unwrap() as z.ZodType));
  return out;
}

// A default worth showing: one that's a word, a number or a short list of
// them. A section's is what its own keys say, and an empty one is nothing.
const worthSaying = (v: unknown): boolean =>
  typeof v === "number" || typeof v === "boolean" || (typeof v === "string" && v !== "") || (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string" && x !== ""));

const orNull = (json: JsonSchema): JsonSchema => (typeof json.type === "string" ? { ...json, type: [json.type, "null"] } : { anyOf: [json, { type: "null" }] });

// The checks on a schema: its lengths, and whether a function is among them.
function checksOf(schema: z.ZodType) {
  const checks = (schema.def as { checks?: { _zod: { def: { check: string; minimum?: number; maximum?: number } } }[] }).checks ?? [];
  const defs = checks.map((c) => c._zod.def);
  return {
    min: defs.find((d) => d.check === "min_length")?.minimum,
    max: defs.find((d) => d.check === "max_length")?.maximum,
    byFunction: defs.some((d) => d.check === "custom"),
  };
}

function written(schema: z.ZodType, at: string, problems: Problem[]): JsonSchema {
  const all = layers(schema);
  const base = all[all.length - 1];
  const told = all.map((s) => writtenAs.get(s)).find((w) => w !== undefined);
  if (told?.as) return written(told.as as z.ZodType, at, problems);
  const item = lenientItems.get(base);
  if (item) return { type: "array", items: written(item, `${at}[]`, problems) };

  const { min, max, byFunction } = checksOf(base);
  if (byFunction && !told?.rules) problems.push({ at, why: "a function checks it" });
  const rules = told?.rules ?? {};

  if (base instanceof z.ZodObject) return { ...section(base, at, problems), ...rules };
  if (base instanceof z.ZodArray)
    return {
      type: "array",
      items: written(base.element as z.ZodType, `${at}[]`, problems),
      ...(min === undefined ? {} : { minItems: min }),
      ...(max === undefined ? {} : { maxItems: max }),
      ...rules,
    };
  if (base instanceof z.ZodRecord)
    return {
      type: "object",
      propertyNames: written(base.keyType as z.ZodType, `${at}{}`, problems),
      additionalProperties: written(base.valueType as z.ZodType, `${at}{}`, problems),
      ...rules,
    };
  if (base instanceof z.ZodUnion)
    return { anyOf: (base.options as z.ZodType[]).map((o, i) => written(o, `${at}|${kindOf(o) ?? i}`, problems)), ...rules };
  if (base instanceof z.ZodNullable) return { ...orNull(written(base.unwrap() as z.ZodType, at, problems)), ...rules };
  if (base instanceof z.ZodPipe) {
    // What's read before a function has it (.transform), unless the function
    // comes first (z.preprocess) or there are more rules after it (.pipe).
    if (base.in instanceof z.ZodTransform || !(base.out instanceof z.ZodTransform)) problems.push({ at, why: "a function reads it before it's checked" });
    return { ...written(base.in as z.ZodType, at, problems), ...rules };
  }
  if (LEAVES.has(base.def.type)) {
    const json = z.toJSONSchema(base, { target: "draft-7", io: "input" }) as JsonSchema;
    delete json.$schema;
    // zod's own bounds for a whole number, which say nothing here.
    for (const k of ["minimum", "maximum"]) if (Math.abs(json[k] as number) === Number.MAX_SAFE_INTEGER) delete json[k];
    // A secret is in the file encrypted, whatever it was as it was typed.
    const secret = all.some((s) => secretFields.get(s)?.credential || secretFields.get(s)?.atRest);
    if (secret) for (const k of ["minLength", "maxLength", "pattern", "format"]) delete json[k];
    return { ...json, ...rules };
  }
  problems.push({ at, why: `nothing says how a ${base.def.type} is written` });
  return { ...rules };
}

// A card's kind, for a problem's path.
const kindOf = (option: z.ZodType): unknown => (option instanceof z.ZodObject ? (option.shape.type as z.ZodLiteral | undefined)?.value : undefined);

function section(schema: z.ZodObject, at: string, problems: Problem[]): JsonSchema {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];
  for (const [key, field] of Object.entries(schema.shape as Record<string, z.ZodType>)) {
    let json = written(field, at ? `${at}.${key}` : key, problems);
    // Asked, not worked out: what a missing key reads as, and a blank one.
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    const missing = field.safeParse(undefined);
    const blank = field.safeParse(null);
    if (!missing.success) required.push(key);
    else if (worthSaying(missing.data)) json = { ...json, default: missing.data };
    if (
      (json.type === "array" || json.type === "object") &&
      missing.success &&
      blank.success &&
      (same(blank.data, missing.data) || same(blank.data, []))
    )
      json = orNull(json);
    properties[key] = json;
  }
  return { type: "object", properties, ...(required.length > 0 ? { required } : {}), additionalProperties: false };
}

// The schema of one part of the file, with what couldn't be said of it.
export function writtenSchema(schema: z.ZodType): { json: JsonSchema; problems: Problem[] } {
  const problems: Problem[] = [];
  const json = written(schema, "", problems);
  // Its own copy: a mark's rules are shared by every field that has them.
  return { json: JSON.parse(JSON.stringify(json)) as JsonSchema, problems };
}

// `reference`: the reference page's own text, for what each key does.
export function configJsonSchema(version: string, reference: string): JsonSchema {
  const { json, problems } = writtenSchema(configReadSchema);
  if (problems.length > 0)
    throw new Error(`config.yaml's JSON schema can't say:\n${problems.map((p) => `  ${p.at}: ${p.why}`).join("\n")}\nSay how each is written with writtenAs (lib/schema/shared.ts).`);
  const unsaid = describe(json, reference);
  if (unsaid.length > 0) throw new Error(`config.yaml's JSON schema can't take the reference's words:\n${unsaid.map((p) => `  ${p}`).join("\n")}`);
  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    $id: CONFIG_SCHEMA_URL,
    title: `CtrlCenter ${version}'s config.yaml`,
    description: "Every section, with examples: https://boostctrl.github.io/ctrlcenter/reference/config/",
    ...json,
  };
}

