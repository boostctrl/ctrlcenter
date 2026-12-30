// Building blocks shared by the per-domain schema modules. Exported for those
// modules only — the lib/schema.ts barrel deliberately does not re-export them.
import { z } from "zod";

// How a field is written in config.yaml, where a function reads or checks it,
// so its schema can't say: for the file's JSON schema
// (lib/config-json-schema.ts), which refuses to leave one out.
// - `as`: the zod schema of what's written, in place of its own. Not typed as
//   one, as a registry's types follow it into every method.
// - `rules`: what the function checks, in JSON Schema's words, beside what its
//   own schema says; empty when that takes the app, with a comment saying so.
export type JsonSchema = Record<string, unknown>;
export const writtenAs = z.registry<{ as: unknown; rules?: undefined } | { as?: undefined; rules: JsonSchema }>();

// 6-digit hex color (matches what <input type="color"> produces and the
// client-side theme sanitizers accept).
export const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Must be a #rrggbb color");

// z.string().url() accepts any valid URL — including `javascript:`, `data:`,
// and `vbscript:` schemes. App/bookmark URLs are rendered as <a href> on the
// public dashboard, so an unsafe scheme would be stored XSS. Restrict to http(s).
export const httpUrlPattern = "^\\s*[Hh][Tt][Tt][Pp][Ss]?://";
export const httpUrl = z
  .string()
  .url()
  .refine((value) => /^https?:\/\//i.test(value.trim()), {
    message: "URL must start with http:// or https://",
  })
  .register(writtenAs, { rules: { pattern: httpUrlPattern } });

// The item schema behind each lenientArray, for code that walks the schemas
// (lib/schema/meta.ts, lib/schema/input.ts) — the array itself is a pipe
// that only knows it holds `unknown`.
export const lenientItems = new WeakMap<z.ZodType, z.ZodType>();

// Parse an array, dropping only the items that fail validation instead of
// failing the whole config. A non-array value falls back to an empty list.
export function lenientArray<T extends z.ZodTypeAny>(item: T) {
  const schema = z
    .array(z.unknown())
    .catch([])
    .transform((arr) =>
      arr.flatMap((value) => {
        const parsed = item.safeParse(value);
        return parsed.success ? [parsed.data as z.infer<T>] : [];
      })
    );
  lenientItems.set(schema, item);
  return schema;
}
