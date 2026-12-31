import { describe, it, expect, beforeAll, afterEach, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import * as YAML from "js-yaml";
import { useScratchConfig, request, adminSession, memberSession, staleSession, latestAuditEntry } from "@/lib/testing/routes";

// #888: the old copies of the config beside it that still hold credentials
// in plaintext, said on the Security checklist and deleted only when the
// admin asks, one named copy at a time.
let POST: typeof import("./route").POST;
let copies: typeof import("@/lib/old-config-copies");
let checklist: typeof import("@/lib/security-checklist");
let dir: string;
let admin: string;

const V2 = path.join(process.cwd(), "lib/__fixtures__/config-2.13.yaml");
// A 3.6-era config.yaml: a two-factor secret in plaintext.
const OLD = YAML.dump({ auth: { totp: { enabled: true, secret: "JBSWY3DPEHPK3PXP", recoveryCodes: [] } } });

beforeAll(async () => {
  const configPath = await useScratchConfig(YAML.dump({ settings: { title: "Home" } }));
  dir = path.dirname(configPath);
  vi.stubEnv("ADMIN_PASSWORD", "correct horse battery");
  ({ POST } = await import("./route"));
  copies = await import("@/lib/old-config-copies");
  checklist = await import("@/lib/security-checklist");
  admin = await adminSession();
  // The first read settles the scratch config.yaml, snapshotting it to
  // config.yaml.bak: done before the copies below are written.
  await (await import("@/lib/config")).readConfigInternal();
});
afterEach(() => vi.unstubAllEnvs());

const put = (name: string, text: string) => fs.writeFile(path.join(dir, name), text, "utf8");
const there = (name: string) =>
  fs.access(path.join(dir, name)).then(
    () => true,
    () => false
  );
const remove = (file: string, session = admin) => POST(request("/api/security/old-copies", { method: "POST", body: { file }, session }));

describe("old copies of the config (#888)", () => {
  it("names the copies holding credentials in plaintext, and how many", async () => {
    await put("config.yaml.bak", OLD);
    await put("config.v2.bak.yaml", await fs.readFile(V2, "utf8"));
    // Not a copy, whatever it holds; and one copy with nothing in plaintext.
    await put("notes.yaml", OLD);
    await put("config.v2.bak.2026-01-02.yaml", YAML.dump({ settings: { title: "Old" } }));
    // And one that isn't a config at all: there's no telling what it holds.
    await put("config.v2.bak.2026-02-03.yaml", "auth:\n  totp:\n    secret: A\n    secret: B\n");
    const found = await copies.oldConfigCopies();
    expect(found.map((c) => c.name)).toEqual(["config.v2.bak.2026-02-03.yaml", "config.v2.bak.yaml", "config.yaml.bak"]);
    expect(found.find((c) => c.name === "config.yaml.bak")).toMatchObject({ plaintext: 1, twoFactor: 1 });
    expect(found.find((c) => c.name === "config.v2.bak.2026-02-03.yaml")?.plaintext).toBeNull();
    expect(found.find((c) => c.name === "config.v2.bak.yaml")?.plaintext).toBeGreaterThan(10);
  });

  it("says so on the checklist, with the file to delete", async () => {
    const { readConfigInternal } = await import("@/lib/config");
    const facts = await checklist.collectSecurityFacts(await readConfigInternal(), { sessions: false });
    // One copy: a row of its own.
    const found = facts.oldCopies!;
    const one = (name: string) => checklist.securityChecklist({ ...facts, oldCopies: found.filter((c) => c.name === name) }).find((r) => r.file)!;
    expect(one("config.v2.bak.2026-02-03.yaml")).toMatchObject({ id: "copy:config.v2.bak.2026-02-03.yaml", level: "warn", title: "config.v2.bak.2026-02-03.yaml can't be read" });
    const bak = one("config.yaml.bak");
    expect(bak).toMatchObject({ id: "copy:config.yaml.bak", level: "warn", title: "config.yaml.bak holds credentials in plain text", file: "config.yaml.bak" });
    // One credential, said as one, and what to do about a two-factor secret.
    expect(bak.detail).toMatch(/holds 1 stored credential in plain text, from before it was encrypted, and a copy of the config folder carries it\. One is a two-factor secret: .*turn that account's two-factor off and on again/);
    // When each was written, which tells two copies apart.
    expect(one("config.v2.bak.yaml").detail).toMatch(/kept on \w{3} \d{1,2}, \d{4} from the upgrade to 3\.0/);

    // #960: several, one row with a line and a Delete each, where each took
    // a paragraph and an item on the Overview of its own.
    const rows = checklist.securityChecklist(facts).filter((r) => r.id.startsWith("cop"));
    expect(rows.map((r) => [r.id, r.level, r.file])).toEqual([["copies", "warn", undefined]]);
    const [all] = rows;
    expect(all.title).toBe("3 old copies of the config need a look");
    expect(all.files!.map((c) => c.name)).toEqual(["config.v2.bak.2026-02-03.yaml", "config.v2.bak.yaml", "config.yaml.bak"]);
    expect(all.files![0].detail).toMatch(/^The 2\.x config, kept on \w{3} \d{1,2}, \d{4} from the upgrade to 3\.0 to go back to: it can't be read as a config, so there's no telling what it holds\.$/);
    // Put there by hand, as an older version kept one: what it was kept
    // before isn't known.
    expect(all.files![2].from).toBeUndefined();
    expect(all.files![2].detail).toMatch(/^Kept on \w{3} \d{1,2}, \d{4} from before an import, an upgrade or a save: 1 stored credential in plain text, a two-factor secret\.$/);
    expect(all.detail).toMatch(/turn that account's two-factor off and on again/);
    expect(all.detail).toMatch(/The one that can't be read may hold passwords or keys: open it to see\./);
  });

  // #960: "from before an import or a format change" left which to guess.
  // It's noted when the copy is kept, as what's in it can't tell: a 3.6
  // import's copy holds what the upgrade steps rewrite too.
  it("says which config.yaml.bak is: from before an upgrade, an import or a save", async () => {
    const { readConfigInternal, replaceConfig } = await import("@/lib/config");
    const { noteKeptBefore } = await import("@/lib/config/kept-before");
    const bak = async () => {
      const facts = await checklist.collectSecurityFacts(await readConfigInternal(), { sessions: false });
      const alone = facts.oldCopies!.filter((c) => c.name === "config.yaml.bak");
      return checklist.securityChecklist({ ...facts, oldCopies: alone }).find((r) => r.file === "config.yaml.bak")!;
    };
    const from = async () => (await copies.oldConfigCopies()).find((c) => c.name === "config.yaml.bak")?.from;
    const live = await fs.readFile(path.join(dir, "config.yaml"), "utf8");
    // One an older version kept, with no note: either.
    expect(await from()).toBeUndefined();
    expect(await bak()).toMatchObject({ detail: expect.stringMatching(/from before an import, an upgrade or a save,/) });
    expect((await bak()).fileFrom).toBeUndefined();

    // A 3.4 file an upgrade rewrote, its search widget retired into the
    // site bar: kept as it was, and noted so.
    const older = YAML.dump({ schemaVersion: 3, widgets: [{ id: "find", type: "search" }], auth: { totp: { enabled: true, secret: "JBSWY3DPEHPK3PXP", recoveryCodes: [] } } });
    await put("config.yaml", older);
    await readConfigInternal();
    expect(await fs.readFile(path.join(dir, "config.yaml.bak"), "utf8")).toBe(older);
    expect(await from()).toBe("upgrade");
    expect(await bak()).toMatchObject({ fileFrom: "upgrade", detail: expect.stringMatching(/from before an upgrade rewrote it in a newer format,/) });

    // An import over a file this version reads as it is, which still holds a
    // key in plaintext: noted as an import's, though the 3.6-era webhooks or
    // search widget an older import's copy might hold would read as an
    // upgrade's.
    const current = YAML.dump({ schemaVersion: 3, integrations: [{ id: "s", type: "sonarr", name: "Sonarr", url: "http://sonarr.lan", apiKey: "abc123" }] });
    await put("config.yaml", current);
    await replaceConfig({ settings: { title: "Imported" } });
    expect(await fs.readFile(path.join(dir, "config.yaml.bak"), "utf8")).toBe(current);
    expect(await from()).toBe("import");
    expect(await bak()).toMatchObject({ fileFrom: "import", detail: expect.stringMatching(/from before an import,/) });

    // A save that had to leave out what it couldn't read.
    await noteKeptBefore(path.join(dir, "config.yaml.bak"), current, "save");
    expect(await from()).toBe("save");
    expect(await bak()).toMatchObject({ fileFrom: "save", detail: expect.stringMatching(/from before a save that left out what CtrlCenter couldn't read in it,/) });

    // Replaced by hand, or by an older version's import: the note is about
    // another copy, and isn't believed.
    await put("config.yaml.bak", OLD);
    expect(await from()).toBeUndefined();
    // The 2.x copies are what they are.
    expect((await copies.oldConfigCopies()).find((c) => c.name === "config.v2.bak.yaml")?.from).toBeUndefined();
    await put("config.yaml", live);
  });

  // #1413: the copies listed under Backup are byte for byte too, so one from
  // before the first save after a hand edit has what was typed in.
  it("names a dated copy by its folder, says what it's from before, and deletes it", async () => {
    const dated = (await copies.oldConfigCopies()).filter((c) => c.name.startsWith("config-copies/"));
    // The upgrade's and the import's above.
    expect(dated.map((c) => [c.name.split(".before-")[1], c.plaintext, c.from])).toEqual([
      ["import.yaml", 1, "import"],
      ["upgrade.yaml", 1, "upgrade"],
    ]);
    const { readConfigInternal } = await import("@/lib/config");
    const facts = await checklist.collectSecurityFacts(await readConfigInternal(), { sessions: false });
    const row = checklist.securityChecklist({ ...facts, oldCopies: [dated[0]] }).find((r) => r.file)!;
    expect(row).toMatchObject({ title: `${dated[0].name} holds credentials in plain text`, fileFrom: "import" });
    expect(row.detail).toMatch(/^The copy of config\.yaml, kept on \w{3} \d{1,2}, \d{4} from before an import, holds 1 stored credential in plain text, .*Delete it if you won't go back to that copy\.$/);
    // Never by a name that leads elsewhere.
    for (const name of ["config-copies/../config.yaml", dated[0].name.replace("config-copies/", ""), `config-copies/x/${dated[0].name.slice(14)}`]) expect((await remove(name)).status).toBe(404);
    for (const c of dated) expect((await remove(c.name)).status).toBe(200);
    expect(await there(dated[0].name)).toBe(false);
    expect(await latestAuditEntry()).toMatchObject({ kind: "copy.deleted", detail: dated[1].name });
  });

  it("is for an admin who has just confirmed it's them", async () => {
    const member = await memberSession("sam");
    expect((await remove("config.yaml.bak", member)).status).toBe(401);
    const stale = await adminSession();
    await staleSession(stale);
    expect((await remove("config.yaml.bak", stale)).status).toBe(403);
    expect(await there("config.yaml.bak")).toBe(true);
  });

  it("deletes only a copy it names: never another file or a path", async () => {
    for (const file of ["config.yaml", "notes.yaml", "../config.yaml", "config.v2.bak.2026-01-02.yaml", "missing.bak"]) {
      expect((await remove(file)).status).toBe(404);
    }
    expect(await there("config.yaml")).toBe(true);
    expect(await there("notes.yaml")).toBe(true);
    expect(await there("config.v2.bak.2026-01-02.yaml")).toBe(true);
  });

  it("deletes a copy it can't read, when asked", async () => {
    expect((await remove("config.v2.bak.2026-02-03.yaml")).status).toBe(200);
    expect(await there("config.v2.bak.2026-02-03.yaml")).toBe(false);
  });

  it("deletes one when asked, and records it", async () => {
    const res = await remove("config.v2.bak.yaml");
    expect(res.status).toBe(200);
    expect(await there("config.v2.bak.yaml")).toBe(false);
    expect(await there("config.yaml.bak")).toBe(true);
    expect(await latestAuditEntry()).toMatchObject({ kind: "copy.deleted", detail: "config.v2.bak.yaml" });
    expect((await copies.oldConfigCopies()).map((c) => c.name)).toEqual(["config.yaml.bak"]);
 
    // config.yaml.bak's note on why it was kept goes with it.
    expect(await there("config.yaml.bak.json")).toBe(true);
    expect((await remove("config.yaml.bak")).status).toBe(200);
    expect(await there("config.yaml.bak")).toBe(false);
    expect(await there("config.yaml.bak.json")).toBe(false);
  });
});
