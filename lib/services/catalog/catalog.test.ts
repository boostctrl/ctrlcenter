import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LITE_CATALOG, LITE_IDS } from ".";
import { liteDefinitionSchema, sayRule } from "./schema";
import { parseLitePath, parseTest } from "../lite-path";
import { SERVICE_IDS, SERVICE_META, serviceOfImage, FULL_SERVICE_IDS } from "../ids";

// The integration definitions (#755): every entry in the catalogue is a
// valid definition whose paths and tests parse, named under its own id.
describe("the catalogue of lite integrations", () => {
  it.each(LITE_IDS)("%s is a valid definition", (id) => {
    const def = LITE_CATALOG[id];
    expect(def.id).toBe(id);
    expect(liteDefinitionSchema.safeParse(def).success).toBe(true);
    for (const m of [...def.fields, ...def.health, { path: def.probe.expect }]) {
      for (const path of [m.path].flat()) expect(parseLitePath(path), path).toBeInstanceOf(Array);
    }
    for (const m of [...def.fields, ...def.health]) for (const w of m.where === undefined ? [] : [m.where].flat()) expect(parseTest(w)).not.toHaveProperty("error");
    for (const h of def.health) expect(parseTest(h.test)).not.toHaveProperty("error");
  });

  it("names no type twice, and none a full integration's", () => {
    expect(new Set(SERVICE_IDS).size).toBe(SERVICE_IDS.length);
    for (const id of LITE_IDS) expect(FULL_SERVICE_IDS as readonly string[]).not.toContain(id);
  });

  it("claims no image another type does", () => {
    for (const id of LITE_IDS) for (const image of LITE_CATALOG[id].images) expect(serviceOfImage(image), image).toBe(id);
  });

  it("marks each lite type, and offers its health rules as one alert switch", () => {
    for (const id of LITE_IDS) {
      expect(SERVICE_META[id].lite).toBe(true);
      expect(SERVICE_META[id].alertConditions?.map((c) => c.id) ?? []).toEqual(LITE_CATALOG[id].health.length > 0 ? ["health"] : []);
    }
    expect(SERVICE_META.sonarr.lite).toBeUndefined();
  });

  it("refuses a definition that reads from a request it doesn't make, or sends a key it doesn't take", () => {
    const base = LITE_CATALOG.immich;
    expect(liteDefinitionSchema.safeParse({ ...base, fields: [{ ...base.fields[0], from: "nope" }] }).success).toBe(false);
    expect(liteDefinitionSchema.safeParse({ ...base, credentials: "none" }).success).toBe(false);
    expect(liteDefinitionSchema.safeParse({ ...base, fields: [{ ...base.fields[0], format: "text" }] }).success).toBe(false);
  });

  it("is listed in README, all of it and in order", () => {
    const readme = readFileSync(path.join(process.cwd(), "README.md"), "utf8");
    const listed = /<!-- lite-integrations -->([\s\S]*?)<!-- \/lite-integrations -->/.exec(readme)?.[1] ?? "";
    const names = listed
      .replace(/\*\*/g, "")
      .split(/,|\band\b/)
      .map((s) => s.replace(/\s+/g, " ").trim())
      .filter(Boolean);
    expect(names).toEqual(LITE_IDS.map((id) => LITE_CATALOG[id].label));
  });
});

describe("a health rule's sentence", () => {
  it("picks the word by the number, and has a general form", () => {
    expect(sayRule("{n} {drive is|drives are} failing", "1")).toBe("1 drive is failing");
    expect(sayRule("{n} {drive is|drives are} failing", "3")).toBe("3 drives are failing");
    expect(sayRule("{n} {drive is|drives are} failing", null)).toBe("Some drives are failing");
    expect(sayRule("A disk is nearly full ({n}%)", null)).toBe("A disk is nearly full");
    expect(sayRule("A disk is nearly full ({n}%)", "96")).toBe("A disk is nearly full (96%)");
  });
});
