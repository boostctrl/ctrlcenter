import { describe, it, expect } from "vitest";
import { configSchema, type Config } from "../schema";
import { bringsLine, bringsWords, importBrings } from "./import-brings";

const config = (over: Record<string, unknown> = {}): Config => configSchema.parse(over);
const person = (id: string, over: Record<string, unknown> = {}) => ({ id, name: id[0].toUpperCase() + id.slice(1), role: "member", passwordHash: "scrypt$hash", enabled: true, ...over });
const sonarr = (over: Record<string, unknown> = {}) => ({ id: "s", type: "sonarr", url: "http://sonarr:8989", apiKey: "k", allowActions: true, ...over });
const words = (file: Config, now: Config) => bringsWords(importBrings(file, now));

describe("what an import brings back", () => {
  it("is nothing for a file like what's there", () => {
    const same = { auth: { users: [person("ana")] }, integrations: [sonarr()] };
    expect(words(config(same), config(same))).toEqual([]);
    expect(bringsLine(importBrings(config(same), config(same)))).toBe("");
    // Nor for one with less than that.
    expect(words(config(), config(same))).toEqual([]);
  });

  it("names the accounts it adds, an admin as one, and whether they can sign in", () => {
    const file = config({ auth: { users: [person("ana", { role: "admin" }), person("bo"), person("cy", { passwordHash: "" }), person("di", { enabled: false })] } });
    expect(words(file, config({ auth: { users: [person("bo")] } }))).toEqual([
      "An account comes back: Ana (an admin). It can sign in with the password it had.",
      "2 accounts come back: Cy and Di. Each can't sign in until you give it a password.",
    ]);
  });

  it("names the services whose actions it turns on, and one that's moved with them on", () => {
    const now = config({ integrations: [sonarr({ allowActions: false }), sonarr({ id: "t" }), sonarr({ id: "u", name: "Second", url: "http://old:8989" })] });
    const file = config({ integrations: [sonarr({ name: "Shows" }), sonarr({ id: "t" }), sonarr({ id: "u", name: "Second" })] });
    expect(words(file, now)).toEqual(["Actions are turned on for Shows and Second."]);
  });

  it("keeps a long list of names short", () => {
    const many = Array.from({ length: 14 }, (_, i) => sonarr({ id: `s${i}`, name: `S${i}` }));
    expect(words(config({ integrations: many }), config())).toEqual(["Actions are turned on for S0, S1, S2, S3, S4, S5, S6, S7, S8, S9 and 4 more."]);
  });

  it("names what's here that more people would see, and nothing that comes with the file", () => {
    const site = (visibility: "public" | "private") =>
      config({
        schemaVersion: 3,
        boards: [{ id: "home", name: "Home", visibility: "public", layout: { sections: [{ widget: "c", span: 12 }] } }, { id: "attic", name: "Attic", visibility, layout: { sections: [{ widget: "n", span: 12 }] } }],
        widgets: [{ id: "c", type: "clock" }, { id: "n", type: "notes", title: "Chores", content: "Mind the step" }],
        apps: [{ id: "nas", name: "NAS", url: "http://nas", private: visibility === "private" }],
      });
    const said = importBrings(site("public"), site("private"));
    expect(bringsWords(said)).toEqual(["More people would see boards: Attic (everyone).", "More people would see apps: NAS (everyone)."]);
    expect(bringsLine(said)).toBe("more people see boards: Attic (everyone); more people see apps: NAS (everyone)");
    expect(words(site("private"), site("public"))).toEqual([]);
    // Nor onto a new site, with none of it.
    expect(words(site("public"), config())).toEqual([]);
  });

  it("says what changes in who may see and do what", () => {
    const file = config({ auth: { permissions: { everyone: ["health"], members: ["health"] } } });
    const said = importBrings(file, config());
    expect(said.permissions).toContain("everyone got");
    expect(bringsWords(said)).toEqual([`Permissions change: ${said.permissions}.`]);
    expect(bringsLine(importBrings(config({ auth: { users: [person("ana")] }, integrations: [sonarr()] }), config()))).toBe("added Ana; actions turned on for Sonarr");
  });
});
