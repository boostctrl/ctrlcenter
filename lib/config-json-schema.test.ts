import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { CONFIG_SCHEMA_URL, configJsonSchema, writtenSchema } from "./config-json-schema";
import { parseConfigYaml } from "./config";
import { configReadSchema, widgetInstanceSchema } from "./schema";
import { encryptValue } from "./config-crypto";
import { THEME_PACKS } from "./theme";
import type { JsonSchema } from "./schema/shared";

// Enough of JSON Schema for what ours is made of, and a refusal of any word
// it doesn't know, so one can't go unchecked.
const WORDS = new Set(["title", "description", "default", "format", "$schema", "$id"]);
const typeOf = (v: unknown): string[] =>
  v === null ? ["null"] : Array.isArray(v) ? ["array"] : typeof v === "number" ? (Number.isInteger(v) ? ["integer", "number"] : ["number"]) : [typeof v];

function mistakes(s: JsonSchema | boolean, v: unknown, at = ""): string[] {
  if (typeof s === "boolean") return s ? [] : [`${at} isn't allowed`];
  const out: string[] = [];
  const map = typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  const say = (ok: boolean, what: string) => void (ok || out.push(`${at} ${what}`));
  const passes = (sub: unknown) => mistakes(sub as JsonSchema, v, at).length === 0;
  for (const [word, rule] of Object.entries(s)) {
    const n = rule as number;
    if (WORDS.has(word) || word === "then" || word === "else") continue;
    else if (word === "type") say([rule].flat().some((t) => typeOf(v).includes(t as string)), `isn't a ${[rule].flat().join(" or ")}`);
    else if (word === "enum") say((rule as unknown[]).includes(v), "isn't one of its words");
    else if (word === "const") say(v === rule, `isn't ${rule}`);
    else if (word === "pattern") say(typeof v !== "string" || new RegExp(rule as string, "u").test(v), "isn't written like that");
    else if (word === "minLength") say(typeof v !== "string" || v.length >= n, "is too short");
    else if (word === "maxLength") say(typeof v !== "string" || v.length <= n, "is too long");
    else if (word === "minimum") say(typeof v !== "number" || v >= n, "is too small");
    else if (word === "maximum") say(typeof v !== "number" || v <= n, "is too big");
    else if (word === "exclusiveMinimum") say(typeof v !== "number" || v > n, "is too small");
    else if (word === "maxItems") say(!Array.isArray(v) || v.length <= n, "has too many");
    else if (word === "minItems") say(!Array.isArray(v) || v.length >= n, "has too few");
    else if (word === "items") {
      if (Array.isArray(v)) v.forEach((x, i) => out.push(...mistakes(rule as JsonSchema, x, `${at}[${i}]`)));
    } else if (word === "required") {
      for (const k of rule as string[]) if (map) say(k in map, `has no ${k}`);
    } else if (word === "propertyNames") {
      for (const k of Object.keys(map ?? {})) out.push(...mistakes(rule as JsonSchema, k, `${at}.${k}`));
    } else if (word === "properties") {
      for (const [k, sub] of Object.entries(rule as Record<string, JsonSchema>)) if (map && k in map) out.push(...mistakes(sub, map[k], `${at}.${k}`));
    } else if (word === "additionalProperties") {
      for (const [k, x] of Object.entries(map ?? {})) if (!(k in ((s.properties as object) ?? {}))) out.push(...mistakes(rule as JsonSchema, x, `${at}.${k}`));
    } else if (word === "not") say(!passes(rule), "is what it may not be");
    else if (word === "anyOf") {
      const each = (rule as JsonSchema[]).map((o) => mistakes(o, v, at));
      // The card's own kind's, over what the other kinds make of it.
      if (each.every((e) => e.length > 0)) out.push(...(each.find((e) => !e.some((m) => /\.type isn't /.test(m))) ?? [`${at} isn't any of its kinds`]));
    } else if (word === "if") {
      const next = passes(rule) ? s.then : s.else;
      if (next) out.push(...mistakes(next as JsonSchema, v, at));
    } else throw new Error(`The check doesn't know "${word}"`);
  }
  return out;
}

const ROOT = path.resolve(__dirname, "..");
const REFERENCE = fs.readFileSync(path.join(ROOT, "site", "src", "content", "docs", "reference", "config.md"), "utf8");
const schema = configJsonSchema("9.9.9", REFERENCE);
const read = (file: unknown) => mistakes(schema, file);
const at = (...keys: (string | number)[]): JsonSchema => keys.reduce<unknown>((s, k) => (s as Record<string, unknown>)[k], schema) as JsonSchema;
const card = (type: string) => (at("properties", "widgets", "items", "anyOf") as unknown as { properties: Record<string, JsonSchema>; required: string[] }[]).find((o) => o.properties.type.const === type)!;

describe("config.yaml's JSON schema (#1422)", () => {
  // When this fails, a field is read or checked by a function: say beside it
  // how it's written, with writtenAs (lib/schema/shared.ts).
  it("says every part of the file", () => {
    expect(writtenSchema(configReadSchema).problems).toEqual([]);
    expect(schema).toMatchObject({ $id: CONFIG_SCHEMA_URL, title: "CtrlCenter 9.9.9's config.yaml" });
  });

  it("names what it can't say, by where it is", () => {
    const word = z.string();
    const { problems } = writtenSchema(
      z.object({
        fine: word.trim().min(1).optional(),
        refined: word.refine((v) => v !== "no"),
        rows: z.array(z.object({ any: z.unknown(), day: z.date() })),
        first: z.preprocess((v) => v, word),
        after: word.transform(Number).pipe(z.number().max(3)),
        custom: z.custom<string>((v) => v === "yes"),
      })
    );
    expect(problems.map((p) => p.at)).toEqual(["refined", "rows[].any", "rows[].day", "first", "first", "after", "custom"]);
  });

  it("takes what the app writes, and every example", () => {
    expect(read(configReadSchema.parse({}))).toEqual([]);
    expect(read(parseConfigYaml(fs.readFileSync(path.join(ROOT, "config/config.example.yaml"), "utf8")))).toEqual([]);
    const docs = path.join(ROOT, "site/src/content/docs");
    const pages = fs.readdirSync(docs, { recursive: true, encoding: "utf8" }).filter((f) => /\.mdx?$/.test(f));
    const examples = pages.flatMap((f) =>
      [...fs.readFileSync(path.join(docs, f), "utf8").matchAll(/^([ \t]*)```yaml title="config\.yaml"\n([\s\S]*?)\n\1```/gm)].map((m) => ({
        page: f,
        text: m[2].split("\n").map((l) => l.slice(m[1].length)).join("\n"),
      }))
    );
    expect(examples.length).toBeGreaterThan(15);
    for (const e of examples) expect({ ...e, mistakes: read(parseConfigYaml(e.text)) }).toEqual({ ...e, mistakes: [] });
  });

  it("asks for no key the file is read without", () => {
    expect(schema).not.toHaveProperty("required");
    for (const type of widgetInstanceSchema.options.map((o) => o.shape.type.value)) {
      expect(card(type).required).toEqual(["id", "type"]);
      expect(widgetInstanceSchema.safeParse({ id: "one", type }).success).toBe(true);
    }
    // Every other key it asks for, by where: without it, that part is left out.
    const asked = new Map<string, string>();
    const walk = (s: unknown, where: string): void => {
      if (typeof s !== "object" || s === null) return;
      if (Array.isArray(s)) return s.forEach((x) => walk(x, where));
      const { required, properties, items, anyOf, additionalProperties } = s as Record<string, unknown>;
      if (required) asked.set(where, (required as string[]).join(" "));
      for (const [k, sub] of Object.entries((properties as object) ?? {})) walk(sub, where ? `${where}.${k}` : k);
      walk(items, `${where}[]`);
      walk(anyOf, where);
      walk(additionalProperties, `${where}{}`);
    };
    walk(schema, "");
    expect(Object.fromEntries([...asked].filter(([k]) => !/tune|status(Light)?$|wallpaper|dark$|light$/i.test(k)))).toEqual({
      "apps[]": "id name",
      "bookmarks[]": "id name url",
      "groups[]": "id name",
      "integrations[]": "id type",
      "widgets[]": "id type",
      "widgets[].entities[]": "id",
      "boards[]": "id",
      "boards[].layout.sections[]": "widget",
      "boards[].layout.phone[]": "widget",
      "boards[].layout.areas[]": "id",
      "fonts[]": "id name",
      "settings.media.leaveOut[]": "integration library",
      "settings.alerts.channels[]": "id type",
      "settings.statusAnnouncements[]": "id",
      "settings.webhooks.buttons[]": "id",
      "auth.totp.recoveryCodes[]": "hash salt",
      "auth.users[]": "id",
      "auth.users[].totp.recoveryCodes[]": "hash salt",
      "auth.users[].provider": "iss sub",
      "auth.users[].passkeys[]": "id publicKey rpId",
    });
  });

  it("takes a section left blank where that's none", () => {
    expect(read({ apps: null, bookmarks: null, groups: null, widgets: null, boards: null, integrations: null, themes: null, fonts: null })).toEqual([]);
    // And not where the read has it as a mistake.
    expect(read({ settings: { weather: null } })).toEqual([".settings.weather isn't a object"]);
  });

  it.each<[string, unknown, string[]]>([
    ["a key it doesn't know", { bookmark: [] }, [".bookmark isn't allowed"]],
    ["one in a setting", { settings: { titel: "Home" } }, [".settings.titel isn't allowed"]],
    ["one in a card", { widgets: [{ id: "a", type: "notes", text: "Hi" }] }, [".widgets[0].text isn't allowed"]],
    ["a card of no kind", { widgets: [{ id: "a", type: "note" }] }, [".widgets[0] isn't any of its kinds"]],
    ["a design there isn't", { settings: { theme: { design: "glas" } } }, [".settings.theme.design isn't one of its words"]],
    ["a font there isn't", { settings: { theme: { font: "comic" } } }, [".settings.theme.font isn't one of its words"]],
    ["an uploaded font", { settings: { theme: { font: "upload0a1b2c3d" } } }, []],
    ["an app with no address", { apps: [{ id: "a", name: "A" }] }, [".apps[0] has no url"]],
    ["an app with a blank one", { apps: [{ id: "a", name: "A", url: null }] }, [".apps[0].url isn't a string"]],
    ["a push check with none", { apps: [{ id: "a", name: "A", checkType: "push" }] }, []],
    ["an address without http", { apps: [{ id: "a", name: "A", url: "nas.lan" }] }, [".apps[0].url isn't written like that"]],
    ["a change to a built-in theme", { themes: [{ key: THEME_PACKS[0].name, hidden: true }] }, []],
    ["a theme of your own with no colors", { themes: [{ key: "mine", name: "Mine" }] }, [".themes[0] has no dark", ".themes[0] has no light"]],
    ["a built-in there isn't", { themes: [{ builtin: "Nrod" }] }, [".themes[0].builtin isn't one of its words"]],
    ["a wallpaper that never loads", { settings: { theme: { wallpaper: { src: "http://example.com/a.png" } } } }, [".settings.theme.wallpaper.src isn't written like that"]],
    ["a picture of the site's own", { settings: { theme: { wallpaper: { src: "http://home.lan/api/icons/uploads/a.png" } } } }, []],
    ["a day that isn't one", { widgets: [{ id: "a", type: "countdown", items: [{ label: "Trip", date: "June 1" }] }] }, [".widgets[0].items[0].date isn't written like that"]],
    ["a section titled with a year", { boards: [{ id: "home", layout: { areas: [{ id: "a", title: 2026 }] } }] }, []],
    ["a newer version's file", { schemaVersion: 99 }, [".schemaVersion is too big"]],
  ])("marks %s", (_, file, expected) => {
    expect(read(file)).toEqual(expected);
  });

  it("takes a secret as the file has it, encrypted", () => {
    const url = encryptValue(`https://hooks.example.com/${"x".repeat(2000)}`, Buffer.alloc(32, 1));
    expect(url.length).toBeGreaterThan(2048);
    expect(read({ settings: { webhooks: { buttons: [{ id: "lights", url }] } } })).toEqual([]);
  });

  it("knows the newest keys", () => {
    expect(card("todo").properties).toHaveProperty("title");
    for (const o of widgetInstanceSchema.options) expect(card(o.shape.type.value).properties.visibility.enum).toEqual(["admin", "members", "public"]);
    expect(card("systemStats").properties.parts).toMatchObject({ default: ["cpu", "memory", "disks"], items: { enum: expect.arrayContaining(["temperature", "network"]) } });
    expect(at("properties", "settings", "properties", "hideFromSearchEngines")).toMatchObject({ type: "boolean", default: false });
  });

  it("says what a key does, in the reference's words (#1525)", () => {
    const app = at("properties", "apps", "items", "properties") as Record<string, JsonSchema>;
    expect(app.onBoards.description).toBe("`false` checks it without showing a tile");
    // Its link leads down the page, which an editor hasn't got.
    expect(app.audience.description).toBe("Who sees it when it's private.");
    expect(at("properties", "integrations").description).toBe("Connections to your services");
    expect((at("properties", "integrations", "items", "properties") as Record<string, JsonSchema>).password.description).toBe("How to sign in");
    expect((at("properties", "boards", "items", "properties", "layout", "properties", "sections", "items", "properties") as Record<string, JsonSchema>).span.description).toBe("Its width in columns, 1 to 24");
    expect(card("greeting").properties.type.description).toBe("It has no settings of its own");
    expect(card("notes").properties.type.description).toBe("Its own settings: `title`, `content`");
    const theme = at("properties", "settings", "properties", "theme", "properties") as Record<string, JsonSchema>;
    expect(theme.headingFont.description).toMatch(/one of the fonts$/);
    expect(theme.accentFromLight.description).toBe(`In light mode. ${theme.accentFrom.description}`);
    expect(JSON.stringify(schema)).not.toMatch(/"description":"[^"]*(?:\]\(|\*\*|\bbelow\b)/);
  });

  it("isn't made when the reference has a setting it doesn't, or a table nobody placed", () => {
    const wrong = REFERENCE.replace("| `onBoards` |", "| `onBoard` |").replace("### Alerts\n", "### Alerts\n\n| Setting | What it does |\n| --- | --- |\n| `enabled` | Sends them |\n");
    expect(() => configJsonSchema("9.9.9", wrong)).toThrow(/table "Setting" under "Alerts"[^]*what apps\[\]\.onBoard does, and there's none/);
  });

  // What it falls back to when it can't be read isn't what it is left out.
  it("says a default only where leaving the key out gives it", () => {
    expect(card("notes").properties.visibility).not.toHaveProperty("default");
    expect(card("attention").properties.visibility.default).toBe("admin");
    expect(at("properties", "settings", "properties", "setupStep")).not.toHaveProperty("default");
    expect(at("properties", "settings", "properties", "timeFormat").default).toBe("12h");
  });
});
