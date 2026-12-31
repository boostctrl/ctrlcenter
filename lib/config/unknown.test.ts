import { beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import * as YAML from "js-yaml";
import { parseDocument, visit, type Pair } from "yaml";
import { openHome, RELEASES } from "../__fixtures__/open";

// A config from a newer release, saved by this one (#1459): a home of the
// newest release here, with a key nobody knows yet in every section and every
// row of it, `later` with a number of its own. A save of anything keeps them.

type Raw = Record<string, unknown>;
const isRecord = (v: unknown): v is Raw => typeof v === "object" && v !== null && !Array.isArray(v);

// Sections whose keys are data, not settings: a name there is the person's.
const DATA = /(^|\.)(alertAfter|alertOver|permissions|groups)$/;

// The file with one `later` in each mapping, and where each one is. A row is
// named by its id, or by the rest of what's in it.
const SECRET = "from-the-future";
function later(text: string): string {
  const doc = parseDocument(text);
  let n = 0;
  visit(doc, {
    Map(_, map, path) {
      const at = path.flatMap((p) => ("key" in p ? [String((p as Pair).key)] : [])).join(".");
      if (DATA.test(at) && !Array.isArray((path.at(-1) as { items?: unknown }).items)) return;
      n += 1;
      const shapes: unknown[] = [`${SECRET}-${n}`, { deeper: [`${SECRET}-${n}`] }, [`${SECRET}-${n}`], `# ${SECRET}-${n}`];
      map.items.splice(n % (map.items.length + 1), 0, doc.createPair("later", shapes[n % 4]) as never);
    },
  });
  return doc.toString({ lineWidth: 0 });
}
function laters(v: unknown, at = ""): string[] {
  if (Array.isArray(v))
    return v.flatMap((row) => {
      if (!isRecord(row)) return laters(row, at);
      const known = Object.fromEntries(Object.entries(row).filter(([k]) => k !== "later"));
      return laters(row, `${at}[${String(row.id ?? row.key ?? row.widget ?? row.hash ?? JSON.stringify(known))}]`);
    });
  if (!isRecord(v)) return [];
  return Object.entries(v).flatMap(([k, x]) => (k === "later" ? [`${at}: ${JSON.stringify(x)}`] : laters(x, at ? `${at}.${k}` : k)));
}

const newest = RELEASES.at(-1)!;
let home: ReturnType<typeof openHome>;
let store: typeof import("../config");
const file = () => home.at("config.yaml");
const onDisk = () => fs.readFileSync(file(), "utf8");
const kept = () => laters(YAML.load(onDisk()));

describe("a config a newer release wrote", () => {
  let before: string[];
  beforeEach(async () => {
    home = openHome(newest);
    fs.writeFileSync(file(), later(onDisk()));
    before = kept();
    store = await import("../config");
    return () => home.close();
  });

  it("has a key of its own in every section and every kind of row", () => {
    expect(before.length).toBeGreaterThan(250);
    for (const at of [/^: /, /^settings\.theme\./, /^settings\.alerts\.channels\[.*\]\.smtp/, /^widgets\[.*\]\.look: /, /^boards\[.*\]\.layout\.sections\[/, /^auth\.users\[.*\]\.totp\.recoveryCodes\[/, /^settings\.statusAnnouncements\[/, /^themes\[/])
      expect(before.filter((k) => at.test(k)).length, String(at)).toBeGreaterThan(0);
  });

  it("names each, and nothing that's in it", async () => {
    const config = await store.readConfigInternal();
    const names = (await store.unknownConfigKeys()).map((k) => k.what);
    expect(names).toHaveLength(before.length);
    expect(names).toEqual(expect.arrayContaining(["later", "settings.later", "settings.theme.later", `app "${config.apps[0].id}".later`, `board "${config.boards[0].id}".later`]));
    expect(names.join()).not.toContain(SECRET);
    expect((await store.unreadConfigEntries()).map((e) => e.what)).toEqual([]);
  });

  it("keeps every one, where it is, when a setting is saved", async () => {
    const lines = onDisk().split("\n");
    await store.updateSettings({ title: "Renamed" });
    const now = onDisk().split("\n");
    expect(now.filter((line, i) => line !== lines[i])).toEqual([expect.stringMatching(/^\s*title: Renamed$/)]);
    expect(now).toHaveLength(lines.length);
  });

  it("keeps them through a save of each part, but for what that takes out", async () => {
    const config = await store.readConfigInternal();
    const gone = (test: RegExp) => before.filter((k) => !test.test(k));
    const [first, second] = config.apps;
    // An app edited, the apps in another order, and one deleted.
    await store.updateApp(first.id, { name: "Another name" });
    expect(kept().sort()).toEqual([...before].sort());
    await store.reorderApps([...config.apps.map((a) => a.id)].reverse());
    expect(kept().sort()).toEqual([...before].sort());
    await store.deleteApp(second.id);
    const app = new RegExp(`^apps\\[${second.id}\\]`);
    expect(kept().filter((k) => k.startsWith("apps")).sort()).toEqual(gone(app).filter((k) => k.startsWith("apps")).sort());
    before = kept();
    // A person signing in, and one removed.
    await store.noteSignIn("admin");
    expect(kept().sort()).toEqual([...before].sort());
    const other = config.auth.users.find((u) => u.id !== "admin")!;
    await store.deleteAccount(other.id);
    expect(kept().sort()).toEqual(before.filter((k) => !k.startsWith(`auth.users[${other.id}]`)).sort());
  });

  it("keeps an id it doesn't know, in rows that have none here", async () => {
    const doc = parseDocument(onDisk());
    const board = (await store.readConfigInternal()).boards.find((b) => b.layout.sections.length > 3)!;
    const at = ["boards", (YAML.load(onDisk()) as { boards: Raw[] }).boards.findIndex((b) => b.id === board.id), "layout", "sections"];
    board.layout.sections.forEach((_, i) => i !== 1 && doc.setIn([...at, i, "id"], `x${i}`));
    fs.writeFileSync(file(), doc.toString({ lineWidth: 0 }));
    const sections = [...board.layout.sections].reverse().slice(0, -1);
    await store.updateBoardLayout(board.id, { sections });
    const rows = (YAML.load(onDisk()) as { boards: { layout: { sections: Raw[] } }[] }).boards[at[1] as number].layout.sections;
    expect(rows.map((r) => [r.widget, r.id])).toEqual(sections.map((s) => { const i = board.layout.sections.indexOf(s); return [s.widget, i === 1 ? undefined : `x${i}`]; }));
    // And everything else that this one doesn't know, in the rest of the file.
    expect(kept().filter((k) => !k.startsWith("boards")).sort()).toEqual(before.filter((k) => !k.startsWith("boards")).sort());
  });

  it("keeps each with its own row where the rows have no name", async () => {
    const config = await store.readConfigInternal();
    const board = config.boards.find((b) => b.layout.sections.length > 3)!;
    const rows = () => laters((YAML.load(onDisk()) as { boards: Raw[] }).boards.find((b) => b.id === board.id)!.layout);
    const was = rows();
    // The first card goes, and the last goes first.
    const [taken, ...left] = board.layout.sections;
    await store.updateBoardLayout(board.id, { sections: [left.at(-1)!, ...left.slice(0, -1)] });
    expect(rows().filter((k) => k.startsWith("sections")).sort()).toEqual(was.filter((k) => k.startsWith("sections") && !k.startsWith(`sections[${taken.widget}]`)).sort());
  });

  it("never lets one out: not to the admin's forms, nor in a backup, nor to the log", async () => {
    const { log } = await import("../log");
    const said = [vi.spyOn(log, "info"), vi.spyOn(log, "warn"), vi.spyOn(log, "error")];
    const config = await store.readConfigInternal();
    await store.updateSettings({ title: "Renamed" });
    const out = [config, store.stripExportSecrets(store.stripAuth(config)), store.accountsForExport(config.auth, true), await store.unknownConfigKeys(), said.map((s) => s.mock.calls)];
    expect(JSON.stringify(out)).not.toContain(SECRET);
    expect(JSON.stringify(said.map((s) => s.mock.calls))).toContain("this version of CtrlCenter doesn't know");
    said.forEach((s) => s.mockRestore());
  });

  it("keeps the accounts' own through an import, which replaces the rest", async () => {
    const config = await store.readConfigInternal();
    await store.replaceConfig(JSON.parse(JSON.stringify(store.stripExportSecrets(store.stripAuth(config)))));
    expect(kept()).toEqual(before.filter((k) => k.startsWith("auth")));
  });
});

describe("an unknown key", () => {
  const SEALED = "enc:v1:";
  const start = async (lines: string[]) => {
    home = openHome(newest);
    fs.writeFileSync(file(), lines.join("\n") + "\n");
    store = await import("../config");
    return () => home.close();
  };
  const SITE = ["schemaVersion: 3", "settings: { title: Home, setupComplete: true }"];

  it("stays gone once someone takes it out of the file", async () => {
    const close = await start([...SITE, "later: 1", "sooner: 2"]);
    await store.readConfigInternal();
    await store.updateSettings({ title: "One" });
    fs.writeFileSync(file(), onDisk().replace("later: 1\n", ""));
    await store.updateSettings({ title: "Two" });
    expect(YAML.load(onDisk())).toMatchObject({ sooner: 2 });
    expect(onDisk()).not.toContain("later");
    close();
  });

  it("isn't one a migration retired, nor one this version knows and can't read", async () => {
    const close = await start([
      "schemaVersion: 2",
      "later: here",
      "settings:",
      "  title: Home",
      "  notes: { enabled: true, content: Hello, later: note }",
      "  search: { engine: 7, later: search }",
      "apps:",
      '  - { id: a, name: A, url: "https://a.example.com", openIn: later }',
    ]);
    // The first thing that happens to it is a save, not a read.
    await store.updateSettings({ title: "Renamed" });
    const saved = YAML.load(onDisk()) as { settings: Raw; apps: Raw[]; later: string };
    expect(saved.later).toBe("here");
    expect(saved.settings).toMatchObject({ title: "Renamed", search: { later: "search" } });
    expect(saved.settings).not.toHaveProperty("notes");
    expect(saved.apps[0]).toMatchObject({ openIn: "later" });
    expect((await store.unknownConfigKeys()).map((k) => k.what)).toEqual(expect.arrayContaining(["later", "settings.search.later", 'app "a".openIn']));
    expect((await store.unknownConfigKeys()).map((k) => k.what)).not.toContain("settings.search.engine");
    close();
  });

  it("is kept, with what it shares, in a file with anchors", async () => {
    const close = await start(["schemaVersion: 3", "mine: &m", "  title: Home", "other: 1", "settings:", "  <<: *m", "  later: { a: 1 }", "apps:", '  - { id: a, name: A, url: "https://a.example.com", later: &l { b: 2 }, sooner: *l }']);
    await store.readConfigInternal();
    // The key that only holds what's used elsewhere isn't one of them: once
    // that's written out where it's used, it goes.
    expect((await store.unknownConfigKeys()).map((k) => k.what)).toEqual(["other", "settings.later", 'app "a".later', 'app "a".sooner']);
    await store.updateSettings({ title: "Renamed" });
    const saved = YAML.load(onDisk()) as Raw;
    expect(saved).toMatchObject({ other: 1, settings: { title: "Renamed", later: { a: 1 } }, apps: [{ id: "a", later: { b: 2 }, sooner: { b: 2 } }] });
    expect(saved).not.toHaveProperty("mine");
    close();
  });

  it("isn't left with a password that was shared with it", async () => {
    const close = await start([
      ...SITE,
      "x-nas: &nas { username: me, password: hunter2 }",
      "integrations:",
      '  - { <<: *nas, id: nas, type: truenas, url: "https://nas.example.com", apiKey: &key k3y-of-mine }',
      "later: { nas: *nas, a: 1 }",
      "sooner: { key: *key }",
      "beside: { a: 1 }",
    ]);
    const { credentialStatus } = await import("../config-crypto");
    const { log } = await import("../log");
    const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
    await store.updateSettings({ title: "Renamed" });
    // What went with it is said by name.
    expect(warn.mock.calls.map(([line]) => line)).toEqual([expect.stringMatching(/^config\.yaml was saved without what CtrlCenter couldn't read in it: later; sooner\. The copy before/)]);
    warn.mockRestore();
    expect(onDisk()).not.toMatch(/hunter2|k3y-of-mine/);
    expect(YAML.load(onDisk())).toMatchObject({ beside: { a: 1 }, integrations: [{ username: "me" }] });
    expect(await credentialStatus(await store.readConfigOnDisk())).toMatchObject({ encrypted: 2, plaintext: 0 });
    expect((await store.readConfigInternal()).integrations[0]).toMatchObject({ password: "hunter2", apiKey: "k3y-of-mine" });
    close();
  });

  it("stops no save when it holds itself", async () => {
    const close = await start([...SITE, "later: &x { self: *x }", "apps:", '  - { id: a, name: A, url: "https://a.example.com" }']);
    const { log } = await import("../log");
    const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
    await store.updateSettings({ title: "Renamed" });
    expect(YAML.load(onDisk())).toMatchObject({ settings: { title: "Renamed" }, apps: [{ id: "a" }] });
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/saved without what CtrlCenter couldn't read in it: later\./));
    warn.mockRestore();
    close();
  });

  it("is said with the one it was probably meant to be", async () => {
    const close = await start([
      SITE[0],
      "borads: []",
      "settings: { tittle: Den, search: { bang: [] }, later: 1 }",
      "apps:",
      '  - { id: a, name: A, url: "https://a.example.com", privat: true, subtitel: x, audience: { group: [kids] } }',
      "widgets:",
      "  - { id: w, type: weather, visibilty: admin }",
    ]);
    const { log } = await import("../log");
    const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
    vi.spyOn(log, "info").mockImplementation(() => {});
    await store.readConfigInternal();
    expect((await store.unknownConfigKeys()).map((k) => [k.what, k.like, k.first])).toEqual(
      expect.arrayContaining([
        ["borads", "boards", undefined],
        ["settings.tittle", "title", undefined],
        ["settings.search.bang", "bangs", undefined],
        ["settings.later", undefined, undefined],
        ['app "a".subtitel', "subtitle", undefined],
        ['app "a".privat', "private", true],
        ['app "a".audience.group', "groups", true],
        ['card "w".visibilty', "visibility", true],
      ])
    );
    warn.mockRestore();
    close();
  });

  it("is said with who can see what it's on, where that was the setting", async () => {
    const close = await start([
      SITE[0],
      "settings: { title: Home, setupComplete: true, statusChecks: false }",
      "later: 1",
      "auth: { users: [{ id: sam, name: Sam, passwordHash: x }] }",
      "boards:",
      "  - { id: home, name: Home, visibilty: private, layout: { sections: [{ widget: apps }, { widget: clock }, { widget: look }, { widget: host }] } }",
      "  - { id: ours, name: Ours, visibility: private, audience: { members: true }, layout: { sections: [{ widget: note }] } }",
      "  - { id: sams, name: Sam's, visibility: private, audience: { users: [sam] }, layout: { sections: [{ widget: list }] } }",
      "  - { id: mine, name: Mine, visibility: private, layout: { sections: [{ widget: days }] } }",
      "widgets:",
      "  - { id: apps, type: apps }",
      "  - { id: clock, type: clock, visibilty: admin }",
      "  - { id: look, type: attention, visibilty: admin }",
      "  - { id: host, type: clock, visibilty: admin }",
      '  - { id: note, type: notes, content: "Hello", visibilty: admin }',
      '  - { id: list, type: notes, content: "Sam", visibilty: admin }',
      '  - { id: days, type: notes, content: "Mine", visibilty: admin }',
      "apps:",
      '  - { id: nas, name: NAS, url: "https://nas.example.com", privat: true }',
      '  - { id: off, name: Off, url: "https://off.example.com", onBoards: false, privat: true }',
      "bookmarks:",
      '  - { id: news, name: News, url: "https://news.example.com", Private: true }',
      '  - { id: bank, name: Bank, url: "https://bank.example.com", private: true, audiense: { members: true } }',
    ]);
    const { log } = await import("../log");
    const info = vi.spyOn(log, "info").mockImplementation(() => {});
    await store.readConfigInternal();
    const seen = Object.fromEntries((await store.unknownConfigKeys()).map((k) => [k.what, k.seen]));
    expect(seen).toEqual({
      later: undefined,
      'board "home".visibilty': "everyone can see this board",
      'card "clock".visibilty': "everyone can see this card",
      // The admins' alone unless it says otherwise.
      'card "look".visibilty': undefined,
      'card "host".visibilty': "everyone can see this card",
      'card "note".visibilty': "every member can see this card",
      'card "list".visibilty': "whoever it's shared with can see this card",
      'card "days".visibilty': undefined,
      'app "nas".privat': "everyone can see this app",
      // On no board, and not checked.
      'app "off".privat': undefined,
      'bookmark "news".Private': "everyone can see this bookmark",
      'bookmark "bank".audiense': undefined,
    });
    // Before `later`, which is first in the file.
    expect(info).toHaveBeenCalledWith(expect.stringContaining('kept in the file as written: board "home".visibilty: did you mean visibility? As written it does nothing, so everyone can see this board; '));
    info.mockRestore();
    close();
  });

  it("isn't what a card or an integration of a newer kind has: that's said in a few words", async () => {
    const close = await start([
      ...SITE,
      "widgets:",
      "  - { id: fish, type: aquarium, tank: 40 }",
      "  - { id: rain, type: wether }",
      "  - { id: none }",
      "integrations:",
      '  - { id: tank, type: aquarium, url: "https://tank.example.com" }',
    ]);
    await store.readConfigInternal();
    expect((await store.unreadConfigEntries()).map((e) => [e.what, e.why, e.kind])).toEqual([
      ['card "fish"', "this version doesn't know this kind of card", true],
      ['card "rain"', "its type isn't one this version knows: did you mean weather?", undefined],
      ['card "none"', "type is missing", undefined],
      ['integration "tank"', "this version doesn't know this kind of integration", true],
    ]);
    close();
  });

  it("is still readable after the key that encrypts credentials is replaced", async () => {
    const close = await start([...SITE, "integrations:", '  - { id: nas, type: truenas, url: "https://nas.example.com", apiKey: known }', '  - { id: odd, type: none, apiKey: "SWAP" }']);
    const crypto = await import("../config-crypto");
    await store.resaveConfig();
    // As a newer version would leave a password of its own: under this key.
    const sealed = /apiKey: "?(enc:v1:[\w-]+)/.exec(onDisk())![1];
    fs.writeFileSync(file(), onDisk().replace("SWAP", sealed) + `later: { password: ${sealed}, other: enc:v1:nothing-opens-this-one-at-all-0000000000000000, id: 123456789012345678 }\n`);
    await store.readConfigInternal();
    await store.rotateConfigKey();
    const now = YAML.load(onDisk()) as { later: { password: string; other: string }; integrations: { apiKey: string }[] };
    const { decryptValue } = crypto;
    const key = Buffer.from(fs.readFileSync(home.at("config.key"), "utf8").trim(), "base64url");
    for (const v of [now.later.password, now.integrations[0].apiKey, now.integrations[1].apiKey]) {
      expect(v).not.toBe(sealed);
      expect(v.startsWith(SEALED)).toBe(true);
      expect(decryptValue(v, [key])?.plain).toBe("known");
    }
    expect(now.later.other).toBe("enc:v1:nothing-opens-this-one-at-all-0000000000000000");
    expect(onDisk()).toContain("id: 123456789012345678");
    close();
  });

  it("isn't named when its name could be a value that lost its place", async () => {
    const close = await start([...SITE, "later:", '  "https://me:hunter2@example.com": 1', '"hunter2 hunter2": x', "404: y", "apps:", '  - { id: a, name: A, url: "https://a.example.com", "tok en": 1 }']);
    await store.readConfigInternal();
    const names = (await store.unknownConfigKeys()).map((k) => k.what);
    expect(names).toEqual(["a key in the file whose name isn't a plain word", "later", "a key in the file whose name isn't a plain word", `a key in app "a" whose name isn't a plain word`]);
    await store.updateSettings({ title: "Renamed" });
    expect(YAML.load(onDisk())).toMatchObject({ "404": "y", "hunter2 hunter2": "x", apps: [{ "tok en": 1 }] });
    close();
  });
});
