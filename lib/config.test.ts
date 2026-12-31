import { THEME_PACKS } from "./theme";
import { inspect } from "util";
import { describe, it, expect, beforeAll, beforeEach, afterAll, afterEach, vi } from "vitest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import * as YAML from "js-yaml";
import type { z } from "zod";
import {
  CONFIG_SCHEMA_VERSION,
  alertChannelSchema,
  appInputSchema,
  bookmarkInputSchema,
  integrationSchema,
  settingsInputSchema,
  newInstance,
} from "./schema";
import { log } from "./log";
import { FOUNDING_ACCOUNT_ID, userSchema } from "./schema/auth";
import { boardSchema } from "./schema/boards";

// config.ts captures CONFIG_PATH at module load, so the env var has to be set
// before the module is imported — hence the dynamic import in beforeAll.
let config: typeof import("./config");

// Fixtures go through the same schemas the API routes parse with, so they pick
// up defaults exactly like real input and can't drift from the stored shape.
const appInput = (v: z.input<typeof appInputSchema>) => appInputSchema.parse(v);
const bookmarkInput = (v: z.input<typeof bookmarkInputSchema>) =>
  bookmarkInputSchema.parse(v);
const settingsInput = (v: z.input<typeof settingsInputSchema>) =>
  settingsInputSchema.parse(v);
let configPath: string;

beforeAll(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ctrlcenter-test-"));
  configPath = path.join(dir, "config.yaml");
  process.env.CONFIG_PATH = configPath;
  config = await import("./config");
});

// The scratch directory goes with the file, rather than piling up in the
// system's temp directory run after run.
afterAll(async () => {
  await fs.rm(path.dirname(configPath), { recursive: true, force: true });
});

beforeEach(async () => {
  // Start each test from a clean slate; readConfigInternal recreates defaults on miss.
  await fs.rm(configPath, { force: true });
  await fs.rm(`${configPath}.bak`, { force: true });
  await fs.rm(`${configPath}.bak.json`, { force: true });
  await fs.rm(path.join(path.dirname(configPath), "upgrade-notice.json"), { force: true });
  // The 2.x backups, dated ones included, and any temp file (#386).
  const dir = path.dirname(configPath);
  for (const f of await fs.readdir(dir))
    if (f.startsWith("config.v2.bak.") || f.endsWith(".tmp")) await fs.rm(path.join(dir, f), { force: true });
});


// One v3 layout row by the instance it places.
const rowOf = <T extends { widget: string }>(sections: readonly T[], widget: string) =>
  sections.find((r) => r.widget === widget);

describe("comment-preserving writes (#279)", () => {
  const comments = (text: string) =>
    text.split("\n").filter((l) => /^\s*#/.test(l) || / #/.test(l));

  it("keeps the example config's comments through admin edits", async () => {
    const example = await fs.readFile(
      path.join(__dirname, "..", "config", "config.example.yaml"),
      "utf8"
    );
    await fs.writeFile(configPath, example, "utf8");
    const before = comments(example);
    expect(before.length).toBeGreaterThan(5);

    const app = await config.createApp(appInput({ name: "Added", url: "https://added.test" }));
    await config.updateSettings(settingsInput({ title: "Renamed" }));
    const ids = (await config.listApps()).map((a) => a.id);
    await config.reorderApps([...ids].reverse());
    await config.deleteApp(app.id);

    const after = await fs.readFile(configPath, "utf8");
    for (const line of before) expect(after).toContain(line.trim());
    const read = await config.readConfigInternal();
    expect(read.settings.title).toBe("Renamed");
    expect(read.apps.map((a) => a.id)).toEqual(ids.filter((id) => id !== app.id).reverse());
  });

  // The README's screenshots are taken from it (scripts/screenshots.mjs,
  // #604): a schema change that drops part of it would show only in a shot.
  it("reads the screenshots' sample config whole", async () => {
    const text = await fs.readFile(path.join(__dirname, "..", "scripts", "screenshots.yaml"), "utf8");
    const raw = YAML.load(text) as {
      apps: unknown[];
      bookmarks: unknown[];
      groups: unknown[];
      widgets: { id: string }[];
      boards: { layout: { sections: unknown[] } }[];
      settings: { alerts: { channels: unknown[] } };
    };
    await fs.writeFile(configPath, text, "utf8");
    const read = await config.readConfigInternal();
    expect(read.apps).toHaveLength(raw.apps.length);
    expect(read.bookmarks).toHaveLength(raw.bookmarks.length);
    expect(read.groups).toHaveLength(raw.groups.length);
    expect(read.widgets.map((w) => w.id)).toEqual(raw.widgets.map((w) => w.id));
    expect(read.boards[0].layout.sections).toHaveLength(raw.boards[0].layout.sections.length);
    expect(read.settings.alerts.channels).toHaveLength(raw.settings.alerts.channels.length);
    expect(read.settings.alerts.channels.find((c) => c.id === "phone")?.quiet.enabled).toBe(true);
    expect(read.settings.webhooks.enabled).toBe(true);
    expect(read.settings.weather.enabled).toBe(true);
  });

  it("still writes a file it can't edit in place (merge keys)", async () => {
    await fs.writeFile(
      configPath,
      "# anchored\nbase: &b\n  title: Home\nsettings:\n  <<: *b\n",
      "utf8"
    );
    await config.updateSettings(settingsInput({ title: "Merged" }));
    expect((await config.readConfigInternal()).settings.title).toBe("Merged");
  });
});

describe("readConfigInternal", () => {
  it("creates a default config when the file is missing", async () => {
    const result = await config.readConfigInternal();
    expect(result.apps).toEqual([]);
    expect(result.settings.title).toBe("Home");
    // The file should now exist on disk.
    const onDisk = YAML.load(await fs.readFile(configPath, "utf8"));
    expect(onDisk).toBeTruthy();
  });

  // #937: an admin page asked for as its last edit was being stored.
  it("waits for the writes in line where it's asked to", async () => {
    await config.readConfigInternal();
    const saving = config.updateSettings(settingsInput({ title: "Just typed" }));
    expect((await config.readConfigSettled()).settings.title).toBe("Just typed");
    await saving;
    // One that fails doesn't keep the page from being drawn.
    const failing = config.updateSettings({ title: 4 } as never).catch(() => "failed");
    expect((await config.readConfigSettled()).settings.title).toBe("Just typed");
    expect(await failing).toBe("failed");
  });

  it("creates it whole when several read it first at once, and leaves nothing beside it (#923)", async () => {
    const results = await Promise.all(Array.from({ length: 8 }, () => config.readConfigInternal()));
    expect(results.every((r) => r.settings.title === "Home")).toBe(true);
    const beside = (await fs.readdir(path.dirname(configPath))).filter((n) => n.startsWith(path.basename(configPath)));
    expect(beside).toEqual([path.basename(configPath)]);
  });

  it("treats an empty or comment-only file as all defaults", async () => {
    for (const text of ["", "\n   \n", "# nothing configured yet\n"]) {
      await fs.writeFile(configPath, text, "utf8");
      const result = await config.readConfigInternal();
      expect(result.settings.title).toBe("Home");
      expect(result.apps).toEqual([]);
    }
  });

  it("honors YAML merge keys and keeps unquoted dates as strings", async () => {
    await fs.writeFile(
      configPath,
      [
        "defaults: &app",
        "  subtitle: shared",
        "  icon: ''",
        "apps:",
        "  - <<: *app",
        "    id: a1",
        "    name: Plex",
        "    url: https://plex.example.com",
        "settings:",
        "  title: 2026-12-25",
        "",
      ].join("\n"),
      "utf8"
    );
    const result = await config.readConfigInternal();
    expect(result.apps[0]).toMatchObject({ name: "Plex", subtitle: "shared" });
    expect(result.settings.title).toBe("2026-12-25");
  });

  it("stamps the schema version on write, and reads files without one", async () => {
    // A pre-field file (no schemaVersion) reads fine…
    await fs.writeFile(configPath, YAML.dump({ settings: { title: "Old" } }), "utf8");
    expect((await config.readConfigInternal()).settings.title).toBe("Old");
    // …and the next write records the current version.
    await config.updateSettings(settingsInput({ title: "New" }));
    const onDisk = YAML.load(await fs.readFile(configPath, "utf8")) as {
      schemaVersion: number;
    };
    expect(onDisk.schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
  });

  it("refuses a file written by a newer release, leaving it untouched (#288)", async () => {
    const newer = YAML.dump({ schemaVersion: CONFIG_SCHEMA_VERSION + 1, settings: {}, boards: [] });
    await fs.writeFile(configPath, newer, "utf8");
    await expect(config.readConfigInternal()).rejects.toThrow(/newer CtrlCenter/);
    expect(await fs.readFile(configPath, "utf8")).toBe(newer);
  });

  it("rejects a file with more than one YAML document", () => {
    expect(() => config.parseConfigYaml("a: 1\n---\nb: 2\n")).toThrow(
      /single YAML document/
    );
  });

  it("says what's wrong with a file it can't read, and nothing that's in it (#858)", async () => {
    for (const [yaml, why] of [
      ["settings:\n  title: hunter2\nsettings:\n  title: Two\n", "duplicated mapping key, at line 3"],
      ["auth:\n  passwordHash: *hunter2\n", "unidentified alias, at line 2"],
      ['auth:\n  passwordHash: "hunter2\n', "at line"],
    ]) {
      await fs.writeFile(configPath, yaml, "utf8");
      const error = await config.readConfigInternal().then(() => null, (e: unknown) => e);
      expect(String(error)).toContain("config.yaml isn't valid YAML");
      expect(String(error)).toContain(why);
      expect(inspect(error, { depth: null, showHidden: true })).not.toContain("hunter2");
    }
  });

  it("drops a malformed hand-edited row instead of failing the whole load", async () => {
    // One valid app and two invalid ones (bad URL, empty name) written by hand.
    await fs.writeFile(
      configPath,
      YAML.dump({
        apps: [
          { id: "a", name: "Good", url: "https://ok.example.com" },
          { id: "b", name: "Bad URL", url: "not-a-url" },
          { id: "c", name: "", url: "https://empty-name.example.com" },
        ],
      }),
      "utf8"
    );
    const result = await config.readConfigInternal();
    expect(result.apps.map((a) => a.id)).toEqual(["a"]);
  });
});

describe("what the read can't take (#885)", () => {
  const file = [
    "schemaVersion: 3",
    "settings:",
    "  title: Home",
    "  statusInterval: 90 # every hour and a half",
    "  weather:",
    "    enabled: true",
    "    units: celsius",
    "apps:",
    "  - { id: one, name: One, url: \"https://one.example.com\" }",
    "  # Two, by hand",
    "  - { id: two, nmae: Two, url: \"https://two.example.com\" }",
    "  - { id: three, name: Three, url: \"https://three.example.com\" }",
    "",
  ].join("\n");

  it("reads a setting that isn't valid as its default, and says what was left out", async () => {
    await fs.writeFile(configPath, file, "utf8");
    const read = await config.readConfigInternal();
    expect(read.settings.title).toBe("Home");
    expect(read.settings.statusInterval).toBe(5);
    // Only the field with the mistake falls back, not its section.
    expect(read.settings.weather.enabled).toBe(true);
    expect(read.apps.map((a) => a.id)).toEqual(["one", "three"]);
    const unread = await config.unreadConfigEntries();
    expect(unread.map((e) => e.what)).toEqual(["settings.statusInterval", "settings.weather.units", 'app "two"']);
    expect(unread[2].why).toBe("name is missing");
  });

  it("leaves out an app with no URL that isn't a push check, and says why (#775)", async () => {
    await fs.writeFile(
      configPath,
      'schemaVersion: 3\napps:\n  - { id: job, name: Job, checkType: push }\n  - { id: bare, name: Bare, url: , checkType: push }\n  - { id: one, name: One }\n  - { id: two, name: Two, url: "", checkType: tcp }\n',
      "utf8"
    );
    expect((await config.readConfigInternal()).apps.map((a) => [a.id, a.url])).toEqual([["job", ""], ["bare", ""]]);
    expect((await config.unreadConfigEntries()).map((e) => [e.what, e.why])).toEqual([
      ['app "one"', "It needs a URL: only a push check can go without one"],
      ['app "two"', "It needs a URL: only a push check can go without one"],
    ]);
  });

  it("keeps them in the file, as written, through a save in the admin", async () => {
    await fs.writeFile(configPath, file, "utf8");
    await config.updateSettings(settingsInput({ title: "Renamed" }));
    const after = await fs.readFile(configPath, "utf8");
    expect(after).toContain("title: Renamed");
    expect(after).toContain("statusInterval: 90 # every hour and a half");
    expect(after).toContain("units: celsius");
    expect(after).toContain("# Two, by hand");
    expect(after).toContain("{ id: two, nmae: Two");
    // Fixed in the file, it's back.
    await fs.writeFile(configPath, after.replace("nmae", "name"), "utf8");
    expect((await config.readConfigInternal()).apps.map((a) => a.id)).toEqual(["one", "two", "three"]);
  });

  it("keeps an unread row where it was when the list around it changes", async () => {
    await fs.writeFile(configPath, file, "utf8");
    await config.deleteApp("one");
    await config.createApp(appInput({ name: "Four", url: "https://four.example.com" }));
    const raw = YAML.load(await fs.readFile(configPath, "utf8")) as { apps: { id: string }[] };
    expect(raw.apps.map((a) => a.id).slice(0, 2)).toEqual(["two", "three"]);
    expect(raw.apps).toHaveLength(3);
  });

  it("changes a setting the admin saves, even one that couldn't be read", async () => {
    await fs.writeFile(configPath, file, "utf8");
    await config.updateSettings(settingsInput({ statusInterval: 30 }));
    expect(await fs.readFile(configPath, "utf8")).toContain("statusInterval: 30");
    expect((await config.readConfigInternal()).settings.statusInterval).toBe(30);
  });

  it("names a row with no id, and a repeated id only where the read keeps one", async () => {
    await fs.writeFile(
      configPath,
      YAML.dump({
        schemaVersion: 3,
        apps: [
          { id: "a", name: "A", url: "https://a.example.com" },
          { id: "a", name: "A again", url: "https://a2.example.com" },
          { name: "No id", url: "https://n.example.com" },
        ],
        groups: [
          { id: "g", name: 5 },
          { id: "g", name: "G" },
          { id: "g", name: "G again" },
        ],
      }),
      "utf8"
    );
    const read = await config.readConfigInternal();
    // Both apps named "a" are read; the second valid group "g" isn't.
    expect(read.apps.map((a) => a.name)).toEqual(["A", "A again"]);
    expect(read.groups.map((g) => g.name)).toEqual(["G"]);
    expect(await config.unreadConfigEntries()).toEqual([
      { what: "app at position 3 of apps", why: "id is missing" },
      { what: 'group "g"', why: expect.stringMatching(/^name: /) },
      { what: 'group "g"', why: "another row has the same id" },
    ]);
  });

  it("names the rows a list inside settings, a theme list or a row leaves out (#890)", async () => {
    await fs.writeFile(
      configPath,
      YAML.dump({
        schemaVersion: 3,
        settings: {
          alerts: { channels: [{ id: "home", type: "webhook", url: "https://hook.example.com" }, { id: "pager", type: "carrier pigeon" }] },
          statusAnnouncements: [{ title: "No id" }],
          search: { bangs: "!g" },
        },
        themes: [{ key: "mine", name: "Mine", hidden: "no" }],
        widgets: [{ id: "trips", type: "countdown", items: [{ label: "Trip", date: "2027-01-02" }, 7] }],
        auth: { users: [{ id: "sam", username: "sam", role: "member", passkeys: [{ id: "x" }] }] },
      }),
      "utf8"
    );
    await config.readConfigInternal();
    const unread = await config.unreadConfigEntries();
    expect(unread.map((e) => e.what)).toEqual([
      "settings.search.bangs",
      'settings.alerts.channels "pager"',
      "settings.statusAnnouncements, item 1",
      'themes "mine"',
      'card "trips".items, item 2',
      'account "sam".passkeys "x"',
    ]);
  });

  it("keeps a theme with a mistake, and a row sharing a valid row's id, through a save (#890)", async () => {
    await fs.writeFile(
      configPath,
      [
        "schemaVersion: 3",
        "settings:",
        "  title: Home",
        "groups:",
        "  - { id: g, name: 5 } # the typo",
        "  - { id: g, name: G }",
        "  - { id: g, name: G again }",
        "",
      ].join("\n"),
      "utf8"
    );
    expect((await config.readConfigInternal()).groups.map((g) => g.name)).toEqual(["G"]);
    await config.updateSettings(settingsInput({ title: "Renamed" }));
    let after = await fs.readFile(configPath, "utf8");
    expect(after).toContain("title: Renamed");
    expect(after).toContain("- { id: g, name: 5 } # the typo");
    expect(after).toContain("- { id: g, name: G }");
    expect(after).toContain("- { id: g, name: G again }");
    // A theme of one's own, the gallery as a save writes it, then a theme
    // with a mistake in it.
    await fs.writeFile(configPath, `${after}themes:\n  - { key: dusk, name: Dusk }\n`, "utf8");
    await config.updateSettings(settingsInput({ title: "Gallery" }));
    after = await fs.readFile(configPath, "utf8");
    const last = `builtin: ${THEME_PACKS.at(-1)!.name}`;
    expect(after.trimEnd().endsWith(last)).toBe(true);
    await fs.writeFile(configPath, `${after}  - { key: mine, name: Mine, hidden: no }\n`, "utf8");
    expect((await config.unreadConfigEntries()).map((e) => e.what)).toContain('themes "mine"');
    await config.updateSettings(settingsInput({ title: "Again" }));
    after = await fs.readFile(configPath, "utf8");
    expect(after).toContain("title: Again");
    expect(after).toContain(`${last}\n  - { key: mine, name: Mine, hidden: no }\n`);
  });

  it("keeps rows alike sharing an id as they are, and a nested list's unread rows, through saves (#890)", async () => {
    await fs.writeFile(
      configPath,
      YAML.dump({
        schemaVersion: 3,
        settings: { title: "Home", statusAnnouncements: [{ title: "No id" }] },
        groups: [
          { id: "g", name: "G" },
          { id: "g", name: "G" },
          { id: "h", name: "H" },
        ],
        widgets: [{ id: "trips", type: "countdown", items: [{ label: "Trip", date: "2027-01-02" }, 7] }],
      }),
      "utf8"
    );
    for (const title of ["One", "Two", "Three"]) await config.updateSettings(settingsInput({ title }));
    const raw = YAML.load(await fs.readFile(configPath, "utf8")) as {
      settings: { title: string; statusAnnouncements: unknown[] };
      groups: { id: string }[];
      widgets: { items: unknown[] }[];
    };
    expect(raw.settings.title).toBe("Three");
    expect(raw.groups.map((g) => g.id)).toEqual(["g", "g", "h"]);
    expect(raw.settings.statusAnnouncements).toEqual([{ title: "No id" }]);
    expect(raw.widgets[0].items).toHaveLength(2);
  });

  it("keeps a row that isn't a record, and a list that isn't a list", async () => {
    await fs.writeFile(configPath, `${file}bookmarks: {}\n`.replace('  - { id: three', "  - oops\n  - { id: three"), "utf8");
    await config.readConfigInternal();
    expect((await config.unreadConfigEntries()).map((e) => e.what)).toEqual(
      expect.arrayContaining(["app at position 3 of apps", "bookmarks"])
    );
    await config.updateSettings(settingsInput({ title: "Renamed" }));
    const after = await fs.readFile(configPath, "utf8");
    expect(after).toContain("  - oops\n");
    expect(after).toContain("bookmarks: {}");
  });

  it("keeps them, without the comments, in a file it can't edit in place", async () => {
    await fs.writeFile(configPath, `base: &b\n  title: Home\n${file.replace("settings:\n  title: Home\n", "settings:\n  <<: *b\n")}`, "utf8");
    await config.updateSettings(settingsInput({ title: "Renamed" }));
    const after = YAML.load(await fs.readFile(configPath, "utf8")) as { apps: { id: string }[]; settings: { statusInterval: number } };
    expect(after.apps.map((a) => a.id)).toEqual(["one", "two", "three"]);
    expect(after.settings.statusInterval).toBe(90);
    expect((await config.readConfigInternal()).settings.title).toBe("Renamed");
  });

  it("doesn't stop a save over a list the read tidies, like repeated tags", async () => {
    await fs.writeFile(
      configPath,
      "schemaVersion: 3\n# mine\napps:\n  - { id: a, name: A, url: \"https://a.example.com\", tags: [TV, tv, Movies] }\n",
      "utf8"
    );
    await config.updateApp("a", appInput({ name: "A2", url: "https://a.example.com" }));
    expect(await fs.readFile(configPath, "utf8")).toContain("# mine");
  });

  it("keeps a sign-in setting with a mistake as strict as before", async () => {
    await fs.writeFile(configPath, "schemaVersion: 3\nsettings:\n  signIn: 5\n", "utf8");
    await expect(config.readConfigInternal()).rejects.toThrow();
  });

  it("says which uploaded font it can't take, and keeps the rest (#825)", async () => {
    await fs.writeFile(
      configPath,
      ["schemaVersion: 3", "fonts:", "  - { id: upload0a1b2c3d, name: Grand Hotel }", "  - { id: ../../etc/passwd, name: No }", "  - { id: upload0a1b2c3d, name: Again }", ""].join("\n"),
      "utf8"
    );
    expect((await config.readConfigInternal()).fonts).toEqual([{ id: "upload0a1b2c3d", name: "Grand Hotel", weight: 400 }]);
    expect(await config.unreadConfigEntries()).toEqual([
      { what: 'font "../../etc/passwd"', why: "id: Not an uploaded font's id" },
      { what: 'font "upload0a1b2c3d"', why: "another row has the same id" },
    ]);
  });

  it("says which part of a theme it doesn't know, with the names that work, and keeps it (#1286)", async () => {
    await fs.writeFile(
      configPath,
      [
        "schemaVersion: 3",
        "settings:",
        "  title: Home",
        "  theme:",
        "    design: Frosted",
        "    scene: Star field # the typo",
        "    font: inter",
        "    density: roomy",
        "    typography: { textSize: large, numberFont: Mono }",
        "    wallpaper: { src: /backgrounds/linen.svg, blur: 400 }",
        "themes:",
        "  - { key: Tide, builtin: Tide, scene: wave }",
        "",
      ].join("\n"),
      "utf8"
    );
    const { theme } = (await config.readConfigInternal()).settings;
    // The site still has a look.
    expect(theme).toMatchObject({ design: "glass", scene: "aurora", font: "inter" });
    const unread = await config.unreadConfigEntries();
    expect(unread.map((e) => e.what)).toEqual([
      "settings.theme.design",
      "settings.theme.scene",
      "settings.theme.density",
      "settings.theme.typography.numberFont",
      "settings.theme.wallpaper",
      'themes "Tide".scene',
    ]);
    expect(unread[1].why).toMatch(/^it isn't one of none, aurora, .*starfield, /);
    expect(unread[1].why).not.toContain("Star field");
    expect(unread[4].why).toMatch(/^blur: /);
    await config.updateSettings(settingsInput({ title: "Renamed" }));
    const after = await fs.readFile(configPath, "utf8");
    expect(after).toContain("title: Renamed");
    expect(after).toContain("scene: Star field # the typo");
    // The parts with no default of their own as well, which the read goes
    // without: a save once took them out, and the notice with them.
    expect(after).toContain("density: roomy");
    expect(after).toContain("numberFont: Mono");
    expect(after).toContain("/backgrounds/linen.svg, blur: 400");
    expect((await config.unreadConfigEntries()).map((e) => e.what)).toEqual(unread.map((e) => e.what));
    // Set in the app, it's the app's.
    const settings = (await config.readConfigInternal()).settings;
    await config.updateSettings(settingsInput({ title: "Renamed", theme: { ...settings.theme, density: "compact" } }));
    expect(await fs.readFile(configPath, "utf8")).toContain("density: compact");
  });

  // #1261: both were read as none, and nothing said why.
  it("says when a card's title is too long or the holidays' country isn't one it knows, and keeps them", async () => {
    const long = "Everything we have at home, in the garage and up at the cabin too";
    await fs.writeFile(
      configPath,
      [
        "schemaVersion: 3",
        "settings:",
        "  title: Home",
        "  calendarPage: { holidays: usa }",
        "widgets:",
        ...["apps", "bookmarks", "status", "sky", "api", "notes"].map((type) => `  - { id: ${type}, type: ${type}, title: "${long}" }`),
        "  - { id: blank, type: apps, title: }",
        "",
      ].join("\n"),
      "utf8"
    );
    const { widgets, settings } = await config.readConfigInternal();
    expect(settings.calendarPage.holidays).toBe("");
    expect(widgets.find((w) => w.id === "sky")).toMatchObject({ title: "" });
    // A note's title has no such limit.
    expect(widgets.find((w) => w.id === "notes")).toMatchObject({ title: long });
    const unread = (await config.unreadConfigEntries()).map((e) => ({ what: e.what, why: e.why }));
    expect(unread).toEqual([
      { what: "settings.calendarPage.holidays", why: "it isn't one of au, ca, ie, nz, za, uk, us" },
      ...["apps", "bookmarks", "status", "sky", "api"].map((id) => ({ what: `card "${id}".title`, why: expect.stringMatching(/60/) })),
    ]);
    await config.updateSettings(settingsInput({ title: "Renamed" }));
    const after = await fs.readFile(configPath, "utf8");
    expect(after).toContain("title: Renamed");
    expect(after).toContain("holidays: usa");
    expect(after.split(long)).toHaveLength(7);
    // Chosen in the app, it's the app's.
    await config.updateSettings(settingsInput({ title: "Renamed", calendarPage: { holidays: "us" } }));
    expect(await fs.readFile(configPath, "utf8")).toContain("holidays: us }");
  });

  it("says which sensor's name is too long, and that a card has more than it shows, and keeps both (#1233)", async () => {
    const long = "x".repeat(61);
    const more = Array.from({ length: 12 }, (_, i) => `      - { id: sensor.n${i} }`);
    await fs.writeFile(
      configPath,
      ["schemaVersion: 3", "widgets:", "  - id: house", "    type: sensors", "    integration: ha", "    entities:", `      - { id: lock.front_door, name: ${long} } # too long`, ...more, ""].join("\n"),
      "utf8"
    );
    const said = [
      { what: 'card "house".entities "lock.front_door".name', why: "A sensor's name is 60 characters at most" },
      { what: 'card "house".entities', why: "it has 13, and a card shows 12" },
    ];
    expect(await config.unreadConfigEntries()).toMatchObject(said);
    const { widgets } = await config.readConfigInternal();
    await config.saveWidget({ ...widgets[0], title: "Around the house" } as (typeof widgets)[number]);
    const after = await fs.readFile(configPath, "utf8");
    expect(after).toContain("title: Around the house");
    expect(after).toContain(`name: ${long} } # too long`);
    expect(await config.unreadConfigEntries()).toMatchObject(said);
  });

  it("says which part of a card's look it doesn't know, reads that part as the theme's, and keeps it (#831)", async () => {
    await fs.writeFile(
      configPath,
      [
        "schemaVersion: 3",
        "widgets:",
        "  - { id: greeting, type: greeting }",
        "  - id: clock",
        "    type: clock",
        "    look: { fill: nome, accent: sky }",
        "  - id: todo",
        "    type: notes",
        "    title: To do",
        "    look:",
        "      title: huge # the typo",
        "  - { id: sky, type: sky, look: none }",
        "",
      ].join("\n"),
      "utf8"
    );
    const read = async () => Object.fromEntries((await config.readConfigInternal()).widgets.map((w) => [w.id, w]));
    const before = await read();
    // Every card is still there, with the parts it can have.
    expect(Object.keys(before)).toEqual(["greeting", "clock", "todo", "sky"]);
    expect(before.clock.look).toEqual({ accent: "sky" });
    const named = async () => (await config.unreadConfigEntries()).map((e) => e.what);
    expect(await config.unreadConfigEntries()).toMatchObject([
      { what: 'card "clock".look.fill', why: "it isn't one of solid, glass, none" },
      { what: 'card "todo".look.title', why: "it isn't one of small, large" },
      { what: 'card "sky".look' },
    ]);
    // A save of something else on the same card leaves them for whoever
    // wrote them, and Overview goes on naming them.
    await config.saveWidget({ ...before.todo, title: "Jobs" } as typeof before.todo);
    let after = await fs.readFile(configPath, "utf8");
    expect(after).toContain("title: Jobs");
    expect(after).toContain("title: huge # the typo");
    expect(after).toContain("fill: nome");
    expect(after).toContain("look: none");
    expect(await named()).toEqual(['card "clock".look.fill', 'card "todo".look.title', 'card "sky".look']);
    // So does setting another part, and setting that one back.
    for (const look of [{ border: "none" }, {}]) {
      await config.saveWidget({ ...before.clock, look } as typeof before.clock);
      after = await fs.readFile(configPath, "utf8");
      expect(after).toContain("fill: nome");
      expect(after).not.toContain("accent: sky");
    }
    // A copy is of what the card wears, not of the typo.
    const copy = await config.duplicateWidget("todo");
    expect(copy).not.toHaveProperty("look");
    await config.removeWidget(copy!.id);
    // Set in the app, it's the app's.
    await config.saveWidget({ ...before.todo, look: { title: "large" } } as typeof before.todo);
    after = await fs.readFile(configPath, "utf8");
    expect(after).toContain("title: large");
    expect(after).not.toContain("huge");
    // And back to the theme, nothing is left of it.
    await config.saveWidget({ ...before.todo, look: {} } as typeof before.todo);
    expect((await read()).todo).not.toHaveProperty("look");
    expect(await named()).toEqual(['card "clock".look.fill', 'card "sky".look']);
  });

  it("says nothing of a file it reads whole", async () => {
    await fs.writeFile(configPath, "schemaVersion: 3\nsettings:\n  title: Fine\n", "utf8");
    await config.readConfigInternal();
    expect(await config.unreadConfigEntries()).toEqual([]);
  });
});

describe("read cache", () => {
  it("hands each caller its own copy", async () => {
    const a = await config.readConfigInternal();
    a.settings.title = "mutated by a caller";
    a.apps.push({ ...a.apps[0], id: "ghost" } as (typeof a.apps)[number]);
    const b = await config.readConfigInternal();
    expect(b.settings.title).toBe("Home");
    expect(b.apps.find((x) => x.id === "ghost")).toBeUndefined();
  });

  it("sees writes and hand edits immediately", async () => {
    await config.readConfigInternal();
    await config.updateSettings(settingsInput({ title: "Via API" }));
    expect((await config.readConfigInternal()).settings.title).toBe("Via API");

    // A hand edit replaces the file outside the app (new mtime/size).
    const onDisk = YAML.load(await fs.readFile(configPath, "utf8")) as {
      settings: { title: string };
    };
    onDisk.settings.title = "Hand edited";
    await fs.writeFile(configPath, YAML.dump(onDisk), "utf8");
    expect((await config.readConfigInternal()).settings.title).toBe("Hand edited");
  });
});

describe("apps CRUD", () => {
  it("mints a push token when an app switches to push, and keeps it (#294)", async () => {
    const created = await config.createApp(appInput({ name: "Job", url: "https://job.test" }));
    expect(created.pushToken).toBe("");
    const pushed = await config.updateApp(created.id, { checkType: "push" });
    expect(pushed.pushToken).toMatch(/^[\w-]{20,}$/);
    await config.updateApp(created.id, { checkType: "http" });
    const back = await config.updateApp(created.id, { checkType: "push" });
    expect(back.pushToken).toBe(pushed.pushToken);
    // Never handed to a public surface.
    expect(config.stripSecrets(await config.readConfigInternal()).apps.find((a) => a.id === created.id)!.pushToken).toBe("");
  });

  // #775: a backup job has no address, and only a push check goes without.
  it("keeps a push app without a URL, and won't take one away from any other check", async () => {
    const job = await config.createApp(appInput({ name: "Nightly backup", checkType: "push" }));
    expect(job).toMatchObject({ url: "", checkType: "push" });
    expect(job.pushToken).toMatch(/^[\w-]{20,}$/);
    // Read back from the file as it was saved.
    expect((await config.readConfigInternal()).apps.find((a) => a.id === job.id)).toMatchObject({ url: "", checkType: "push" });
    expect(await config.unreadConfigEntries()).toEqual([]);
    await expect(config.updateApp(job.id, { checkType: "http" })).rejects.toThrow("It needs a URL");
    expect((await config.listApps()).find((a) => a.id === job.id)!.checkType).toBe("push");
    // A wrong one is refused in the same words as ever.
    const refused = (url: string) => appInputSchema.safeParse({ name: "Job", checkType: "push", url }).error?.issues.map((i) => i.message);
    expect(refused("nas")).toEqual(["Invalid URL"]);
    expect(refused("ftp://nas.test")).toEqual(["URL must start with http:// or https://"]);
    // With one, it can be checked another way, and then needs it.
    await config.updateApp(job.id, { checkType: "http", url: "https://nas.test" });
    await expect(config.updateApp(job.id, { url: "" })).rejects.toThrow("It needs a URL");
    expect((await config.updateApp(job.id, { checkType: "push", url: "" })).url).toBe("");
  });

  it("stores per-app check overrides, and null clears one back to the default (#292)", async () => {
    const created = await config.createApp(
      appInput({ name: "NAS", url: "https://nas.test", interval: 15, timeout: 10, retries: 2, port: 8080 })
    );
    expect(created).toMatchObject({ interval: 15, timeout: 10, retries: 2, port: 8080 });
    // An omitted field keeps its value; null removes it.
    const updated = await config.updateApp(created.id, { interval: null, port: null, retries: 3 });
    expect(updated.interval).toBeUndefined();
    expect(updated.port).toBeUndefined();
    expect(updated).toMatchObject({ timeout: 10, retries: 3 });
    const stored = (await config.listApps()).find((a) => a.id === created.id)!;
    expect("interval" in stored).toBe(false);
  });

  it("creates an app with a generated id and persists it", async () => {
    const created = await config.createApp(appInput({
      name: "Plex",
      subtitle: "Movies",
      url: "https://plex.example.com",
      icon: "plex",
    }));
    expect(created.id).toBeTruthy();

    const apps = await config.listApps();
    expect(apps).toHaveLength(1);
    expect(apps[0]).toMatchObject({ name: "Plex", id: created.id });
    // Without the settings of checks it doesn't use (#897).
    const text = await fs.readFile(configPath, "utf8");
    expect(text).toContain("name: Plex");
    expect(text).not.toMatch(/keyword|jsonQuery|pushToken/);
  });

  it("partially updates an app, leaving other fields untouched", async () => {
    const created = await config.createApp(appInput({
      name: "Plex",
      subtitle: "Movies",
      url: "https://plex.example.com",
      icon: "plex",
    }));

    const updated = await config.updateApp(created.id, { name: "Plex TV" });
    expect(updated).toMatchObject({
      name: "Plex TV",
      subtitle: "Movies",
      url: "https://plex.example.com",
      icon: "plex",
    });
  });

  it("throws NotFoundError when updating a non-existent app", async () => {
    await expect(
      config.updateApp("missing", { name: "x" })
    ).rejects.toBeInstanceOf(config.NotFoundError);
  });

  it("deletes an app", async () => {
    const created = await config.createApp(appInput({
      name: "Plex",
      subtitle: "",
      url: "https://plex.example.com",
      icon: "",
    }));
    await config.deleteApp(created.id);
    expect(await config.listApps()).toHaveLength(0);
  });

  it("restores a deleted app with its id at its old position, once (#307)", async () => {
    const make = (name: string) =>
      config.createApp(appInput({ name, url: `https://${name}.example.com` }));
    const a = await make("a");
    const b = await make("b");
    const c = await make("c");
    await config.deleteApp(b.id);
    await config.restoreApp(b, 1);
    // A second Undo (double click) is a no-op, not a duplicate.
    await config.restoreApp(b, 1);
    expect((await config.listApps()).map((x) => x.id)).toEqual([a.id, b.id, c.id]);
    // An index past the end clamps to append.
    await config.deleteApp(a.id);
    await config.restoreApp(a, 99);
    expect((await config.listApps()).map((x) => x.name)).toEqual(["b", "c", "a"]);
  });
});

// #937: the page sent the site's copy of its theme after the theme, so leaving
// it at once left the site behind, and out of step with that theme for good.
describe("the site's copy of the theme it wears", () => {
  it("is stored with an edit to that theme, in one write", async () => {
    const base = (await config.getSettings()).theme;
    await config.updateSettings(settingsInput({ theme: { ...base, preset: "Mariana", design: "glass" } }));
    await config.setThemeOverrides([{ builtin: "Mariana", key: "Mariana", design: "flat" }]);
    const design = (await config.getSettings()).theme.design;
    expect([design, (await config.getThemeOverrides())[0].design]).toEqual(["flat", "flat"]);
    // Another theme's edits aren't the site's.
    await config.setThemeOverrides([{ builtin: "Mariana", key: "Mariana", design: "flat" }, { builtin: "Bloom", key: "Bloom", design: "sketch" }]);
    expect((await config.getSettings()).theme.design).toBe("flat");
  });
});

describe("updateSettings generic merge (#287)", () => {
  it("deep-merges a nested section, keeping keys the patch leaves out", async () => {
    await config.updateSettings(
      settingsInput({ weather: { enabled: true, latitude: 51.5, longitude: -0.12, units: "metric" } })
    );
    // A later patch touching one field leaves the rest of the section.
    await config.updateSettings({ weather: { latitude: 48.9 } } as never);
    const weather = (await config.getSettings()).weather;
    expect(weather).toMatchObject({ latitude: 48.9, longitude: -0.12, units: "metric", enabled: true });
  });

  it("replaces the theme whole, so an omitted custom color is cleared", async () => {
    const base = (await config.getSettings()).theme;
    await config.updateSettings(settingsInput({ theme: { ...base, background: "#101010" } }));
    expect((await config.getSettings()).theme.background).toBe("#101010");
    await config.updateSettings(settingsInput({ theme: { ...base } }));
    expect((await config.getSettings()).theme.background).toBeUndefined();
  });

  it("replaces lists, so removing an entry persists", async () => {
    const bang = (key: string) => ({ key, url: `https://${key}.example.com/?q=%s` });
    await config.updateSettings(settingsInput({ search: { bangs: [bang("a"), bang("b")] } }));
    await config.updateSettings(settingsInput({ search: { bangs: [bang("b")] } }));
    expect((await config.getSettings()).search.bangs.map((b) => b.key)).toEqual(["b"]);
  });
});

describe("the setup's progress (#681)", () => {
  it("is kept while the setup is under way, and dropped from the file once it's finished", async () => {
    await config.updateSettings(settingsInput({ setupStep: 2 }));
    expect((await config.getSettings()).setupStep).toBe(2);
    await config.updateSettings(settingsInput({ setupComplete: true }));
    expect((await config.getSettings()).setupStep).toBeUndefined();
    expect(await fs.readFile(configPath, "utf8")).not.toContain("setupStep");
  });
});

describe("updateSettings partial merge", () => {
  it("updates a top-level field without clobbering the others", async () => {
    await config.updateSettings(settingsInput({
      theme: {
        mode: "dark",
        design: "cyber",
        scene: "abyss",
        font: "jakarta",
        accentFrom: "#a78bfa",
        accentTo: "#22d3ee",
      },
      timezone: "America/Chicago",
    }));
    const settings = await config.updateSettings(settingsInput({ title: "Dash" }));

    expect(settings.title).toBe("Dash");
    expect(settings.theme.mode).toBe("dark");
    expect(settings.theme.design).toBe("cyber");
    expect(settings.theme.scene).toBe("abyss");
    expect(settings.timezone).toBe("America/Chicago");
  });

  it("keeps a deleted feed url deleted after migrating a legacy single-url config", async () => {
    // A pre-1.9.6 config: a single legacy `url`, no `urls` list yet.
    await fs.writeFile(
      configPath,
      YAML.dump({
        settings: { feed: { enabled: true, url: "https://old.example/rss" } },
      }),
      "utf8"
    );
    // The migrations fold the single feed into a feed widget instance (#297)…
    const loaded = await config.readConfigInternal();
    const feed = loaded.widgets.find((w) => w.type === "feed")!;
    expect(feed.type === "feed" && feed.urls).toEqual(["https://old.example/rss"]);
    // …and the admin then clears the row, saving the whole widget list with an
    // empty url list. Nothing is left on disk to resurrect the feed from.
    await config.replaceWidgets(
      loaded.widgets.map((w) => (w.type === "feed" ? { ...w, urls: [] } : w))
    );
    const onDisk = YAML.load(await fs.readFile(configPath, "utf8")) as {
      settings: Record<string, unknown>;
      widgets: Record<string, unknown>[];
    };
    expect("feed" in onDisk.settings).toBe(false);
    expect("feeds" in onDisk.settings).toBe(false);
    expect(onDisk.widgets.find((w) => w.type === "feed")?.urls).toEqual([]);
  });

  it("merges nested weather fields without dropping siblings", async () => {
    await config.updateSettings(settingsInput({
      weather: { latitude: 40, longitude: -75 },
    }));
    const settings = await config.updateSettings(settingsInput({
      weather: { units: "metric" },
    }));

    expect(settings.weather.units).toBe("metric");
    expect(settings.weather.latitude).toBe(40);
    expect(settings.weather.longitude).toBe(-75);
  });

  it("replaces the theme wholesale so custom colors can be cleared", async () => {
    await config.updateSettings(settingsInput({
      theme: {
        mode: "dark",
        design: "glass",
        scene: "aurora",
        font: "jakarta",
        accentFrom: "#a78bfa",
        accentTo: "#22d3ee",
        background: "#101010",
        foreground: "#fafafa",
      },
    }));
    // Re-saving without the colors drops them rather than merging them back in.
    const settings = await config.updateSettings(settingsInput({
      theme: {
        mode: "light",
        design: "flat",
        scene: "aurora",
        font: "jakarta",
        accentFrom: "#a78bfa",
        accentTo: "#22d3ee",
      },
    }));

    expect(settings.theme.mode).toBe("light");
    expect(settings.theme.design).toBe("flat");
    expect(settings.theme.background).toBeUndefined();
    expect(settings.theme.foreground).toBeUndefined();
  });

  it("merges the page-level layout values key by key", async () => {
    await config.updateSettings(settingsInput({ layout: { scale: 110, gap: 16 } }));
    const settings = await config.updateSettings(settingsInput({ layout: { gap: 24 } }));
    expect(settings.layout).toMatchObject({ scale: 110, gap: 24 });
  });

  it("rewrites a legacy width layout to spans on the first read, with a .bak", async () => {
    // A pre-1.3 config on disk, arranged with the old width enum.
    const legacy = {
      settings: {
        layout: { sections: [{ id: "apps", width: "half" }] },
      },
    };
    await fs.writeFile(configPath, YAML.dump(legacy), "utf8");
    const loaded = await config.readConfigInternal();
    expect(rowOf(loaded.boards[0].layout.sections, "apps")).toEqual({ widget: "apps", span: 12, hidden: false });

    // The read itself persisted the span shape, on the home board (#298)…
    const onDisk = YAML.load(await fs.readFile(configPath, "utf8")) as {
      boards: { layout: { sections: { widget: string }[]; columns: number } }[];
    };
    expect(rowOf(onDisk.boards[0].layout.sections, "apps")).toEqual({ widget: "apps", span: 12, hidden: false });
    expect(onDisk.boards[0].layout).not.toHaveProperty("columns");
    // …after snapshotting the pre-migration file verbatim to the .bak.
    const bak = YAML.load(await fs.readFile(`${configPath}.bak`, "utf8"));
    expect(bak).toEqual(legacy);
  });

  it("snapshots the original to .bak when a mutation is the first op on a legacy file", async () => {
    // A pre-2.0 config reaches disk (e.g. an upgrade) and the very first
    // operation is a WRITE — a direct API mutation before any page read
    // triggered the read-path migration + backup. The mutation still migrates
    // the file, so it must take the same .bak snapshot itself.
    const legacy = { settings: { feed: { enabled: true, url: "https://old.example/rss" } } };
    const legacyText = YAML.dump(legacy);
    await fs.writeFile(configPath, legacyText, "utf8");

    // createApp() is the first read-or-write this process makes on the file.
    await config.createApp(appInput({
      name: "First", subtitle: "", url: "https://first.example.com", icon: "",
    }));

    // The untouched original was snapshotted verbatim before the rewrite…
    expect(await fs.readFile(`${configPath}.bak`, "utf8")).toBe(legacyText);
    // …and the live file is migrated (feed folded) with the mutation applied.
    const onDisk = YAML.load(await fs.readFile(configPath, "utf8")) as {
      settings: { feed?: unknown };
      widgets: Record<string, unknown>[];
      apps: { name: string }[];
    };
    expect("feed" in onDisk.settings).toBe(false);
    expect(onDisk.widgets.find((w) => w.type === "feed")?.urls).toEqual(["https://old.example/rss"]);
    expect(onDisk.apps.map((a) => a.name)).toEqual(["First"]);
  });

  // #960: the Security checklist says what the copy was kept before, which
  // what's in it can't tell.
  it("notes beside the .bak what it was kept before", async () => {
    const { keptBefore } = await import("./config/kept-before");
    const bak = `${configPath}.bak`;
    const why = async () => keptBefore(bak, await fs.readFile(bak, "utf8"));
    const legacy = YAML.dump({ settings: { feed: { enabled: true, url: "https://old.example/rss" } } });
    // An upgrade on the first read…
    await fs.writeFile(configPath, legacy, "utf8");
    await config.readConfigInternal();
    expect(await why()).toBe("upgrade");
    // …or on the first write.
    await fs.writeFile(configPath, legacy.replace("old.example", "older.example"), "utf8");
    await config.createApp(appInput({ name: "First", subtitle: "", url: "https://first.example.com", icon: "" }));
    expect(await fs.readFile(bak, "utf8")).toContain("older.example");
    expect(await why()).toBe("upgrade");
    // An import.
    await config.replaceConfig({ settings: { title: "Imported" } });
    expect(await fs.readFile(bak, "utf8")).toContain("First");
    expect(await why()).toBe("import");
    // The note is about that copy alone: one put there another way has none.
    await fs.writeFile(bak, legacy, "utf8");
    expect(await why()).toBeUndefined();
  });

  it("does not write a spurious .bak when mutating a current-shape config", async () => {
    // A mutation on an already-current file must NOT snapshot — otherwise every
    // write would clobber a real import backup with the live config.
    await config.updateSettings(settingsInput({ title: "Current" }));
    await fs.rm(`${configPath}.bak`, { force: true });
    await config.createApp(appInput({
      name: "X", subtitle: "", url: "https://x.example.com", icon: "",
    }));
    await expect(fs.access(`${configPath}.bak`)).rejects.toBeTruthy();
  });

  describe("the 2.x → 3.0 upgrade (#306)", () => {
    const v2Text = [
      "# my homelab",
      "schemaVersion: 2",
      "settings:",
      "  title: Lab",
      "  notes: { content: hello }",
      "  layout:",
      "    sections:",
      "      - { id: notes, span: 8 }",
      "      - { id: apps, span: 24 }",
      "apps:",
      "  - { id: a1, name: NAS, url: 'http://nas.lan' }",
      "bookmarks:",
      "  - { id: b1, name: Wiki, url: 'https://wiki.example', category: Docs }",
      "",
    ].join("\n");
    const v2Backup = () => path.join(path.dirname(configPath), "config.v2.bak.yaml");

    it("keeps the 2.x file once as config.v2.bak.yaml, and leaves the admin a notice", async () => {
      await fs.writeFile(configPath, v2Text, "utf8");
      const loaded = await config.readConfigInternal();
      expect(loaded.boards[0].layout.sections.map((r) => r.widget)).toContain("notes");
      expect(await fs.readFile(v2Backup(), "utf8")).toBe(v2Text);
      const notice = await config.readUpgradeNotice();
      expect(notice).toMatchObject({ from: 2, to: 3, boards: 1, backup: "config.v2.bak.yaml" });
      expect(notice!.widgets).toBeGreaterThan(0);
      expect(notice!.groups).toBe(1);
      await config.dismissUpgradeNotice();
      expect(await config.readUpgradeNotice()).toBeNull();
    });

    describe("with a config.v2.bak.yaml already there (#386)", () => {
      const day = "2026-10-20";
      const named = (name: string) => path.join(path.dirname(configPath), name);
      beforeEach(() => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.setSystemTime(new Date(`${day}T12:00:00Z`));
      });
      afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
      });

      it("names it again when it holds this same file", async () => {
        await fs.writeFile(v2Backup(), v2Text, "utf8");
        await fs.writeFile(configPath, v2Text, "utf8");
        await config.readConfigInternal();
        expect(await fs.readFile(v2Backup(), "utf8")).toBe(v2Text);
        await expect(fs.access(named(`config.v2.bak.${day}.yaml`))).rejects.toBeTruthy();
        expect(await config.readUpgradeNotice()).toMatchObject({ backup: "config.v2.bak.yaml" });
      });

      it("never overwrites a different one: this file gets a dated name, which the notice and the log give", async () => {
        const info = vi.spyOn(log, "info").mockImplementation(() => {});
        // An rc tester's copy: restoring it to roll back left it in place, and
        // 2.x ran on for weeks after.
        await fs.writeFile(v2Backup(), "the rc upgrade's copy", "utf8");
        await fs.writeFile(configPath, v2Text, "utf8");
        // The upgrade on a first write, not a read.
        await config.createApp(appInput({ name: "First", url: "https://first.example.com" }));
        expect(await fs.readFile(v2Backup(), "utf8")).toBe("the rc upgrade's copy");
        expect(await fs.readFile(named(`config.v2.bak.${day}.yaml`), "utf8")).toBe(v2Text);
        expect(await config.readUpgradeNotice()).toMatchObject({
          from: 2,
          to: 3,
          backup: `config.v2.bak.${day}.yaml`,
        });
        const lines = info.mock.calls.map(([msg]) => msg);
        expect(lines.find((l) => l.startsWith("upgraded config.yaml to 3.0"))).toContain(
          `the 2.x file is kept as config.v2.bak.${day}.yaml`
        );
      });

      it("counts on when the dated name is taken too", async () => {
        await fs.writeFile(v2Backup(), "the rc upgrade's copy", "utf8");
        await fs.writeFile(named(`config.v2.bak.${day}.yaml`), "a torn copy", "utf8");
        await fs.writeFile(configPath, v2Text, "utf8");
        await config.readConfigInternal();
        expect(await fs.readFile(named(`config.v2.bak.${day}.yaml`), "utf8")).toBe("a torn copy");
        expect(await fs.readFile(named(`config.v2.bak.${day}.2.yaml`), "utf8")).toBe(v2Text);
        expect(await config.readUpgradeNotice()).toMatchObject({ backup: `config.v2.bak.${day}.2.yaml` });
      });
    });

    it("leaves a 3.0 config alone", async () => {
      await config.updateSettings(settingsInput({ title: "Already 3" }));
      await config.readConfigInternal();
      await expect(fs.access(v2Backup())).rejects.toBeTruthy();
      expect(await config.readUpgradeNotice()).toBeNull();
    });
  });

  it("doubles a 1.3-era 12-column span layout once, and never again", async () => {
    // A 1.3 config on disk: spans on the 12-column grid, no `columns` marker.
    await fs.writeFile(
      configPath,
      YAML.dump({
        settings: {
          layout: {
            sections: [
              { id: "apps", span: 6, hidden: false },
              { id: "bookmarks", span: 12, hidden: false },
            ],
          },
        },
      }),
      "utf8"
    );
    const loaded = await config.readConfigInternal();
    expect(rowOf(loaded.boards[0].layout.sections, "apps")?.span).toBe(12);
    expect(rowOf(loaded.boards[0].layout.sections, "bookmarks")?.span).toBe(24);

    // The first read persisted the doubled spans + marker; later reads and
    // writes must not double them a second time.
    await config.updateSettings(settingsInput({ title: "Dash" }));
    const reloaded = await config.readConfigInternal();
    expect(rowOf(reloaded.boards[0].layout.sections, "apps")?.span).toBe(12);
    expect(rowOf(reloaded.boards[0].layout.sections, "bookmarks")?.span).toBe(24);
    expect(reloaded.boards[0].layout).not.toHaveProperty("columns");
  });

  it("migrates a pre-2.0 backup file on import", async () => {
    // An export taken before 2.0.0 carries the legacy shapes; replaceConfig
    // must fold them exactly like the on-disk migration does.
    const replaced = await config.replaceConfig({
      settings: {
        feed: { enabled: true, url: "https://old.example/rss" },
        layout: {
          sections: [
            { id: "apps", span: 6, hidden: false },
            { id: "bookmarks", width: "half", spaceBelow: 40 },
          ],
        },
      },
      apps: [],
      bookmarks: [],
    });
    const feed = replaced.widgets.find((w) => w.type === "feed");
    expect(feed?.type === "feed" && feed.urls).toEqual(["https://old.example/rss"]);
    expect(rowOf(replaced.boards[0].layout.sections, "apps")).toEqual({ widget: "apps", span: 12, hidden: false });
    expect(rowOf(replaced.boards[0].layout.sections, "bookmarks")).toEqual({
      widget: "bookmarks",
      span: 12,
      hidden: false,
      space: { bottom: 40 },
    });
    expect(replaced.boards[0].layout).not.toHaveProperty("columns");
  });
});

// config.yaml, its .bak and the 2.x backup hold the password hash, the TOTP
// secret and integration keys (#386).
describe("config files on disk (#386)", () => {
  const dir = () => path.dirname(configPath);
  const mode = async (file: string) => (await fs.stat(file)).mode & 0o777;

  it("creates a missing config.yaml 0600", async () => {
    await config.readConfigInternal();
    expect(await mode(configPath)).toBe(0o600);
  });

  it("writes config.yaml, its .bak and the 2.x backup 0600, past 0644 files and temp files", async () => {
    const v2Backup = path.join(dir(), "config.v2.bak.yaml");
    await fs.writeFile(configPath, "schemaVersion: 2\nsettings:\n  title: Lab\n", "utf8");
    await fs.writeFile(`${configPath}.bak`, "settings:\n  title: Older\n", "utf8");
    // What a crash under an older version left: world-readable temp files.
    for (const f of [`${configPath}.tmp`, `${configPath}.bak.tmp`, `${v2Backup}.tmp`])
      await fs.writeFile(f, "torn", "utf8");
    for (const f of [configPath, `${configPath}.bak`, `${configPath}.tmp`, `${configPath}.bak.tmp`, `${v2Backup}.tmp`])
      await fs.chmod(f, 0o644);

    await config.readConfigInternal();
    expect(await fs.readFile(v2Backup, "utf8")).toContain("title: Lab");
    for (const f of [configPath, `${configPath}.bak`, v2Backup]) expect(await mode(f), f).toBe(0o600);
    expect((await fs.readdir(dir())).filter((f) => f.endsWith(".tmp"))).toEqual([]);

    // And an admin's save keeps it that way.
    await config.updateSettings(settingsInput({ title: "Saved" }));
    expect(await mode(configPath)).toBe(0o600);
  });

  // Empty, blank or comment-only: a crash's leftover as likely as a
  // placeholder. It's read as a new install and rewritten, but the last real
  // snapshot stays the .bak.
  it.each(["", "\n  \n", "# filled in on first start\n"])(
    "keeps the last .bak when config.yaml is %j",
    async (blank) => {
      const lastGood = "settings:\n  title: Last good\n";
      await fs.writeFile(`${configPath}.bak`, lastGood, "utf8");

      await fs.writeFile(configPath, blank, "utf8");
      await config.readConfigInternal();
      expect(YAML.load(await fs.readFile(configPath, "utf8"))).toMatchObject({
        schemaVersion: CONFIG_SCHEMA_VERSION,
      });
      expect(await fs.readFile(`${configPath}.bak`, "utf8")).toBe(lastGood);

      await fs.writeFile(configPath, blank, "utf8");
      await config.createApp(appInput({ name: "First", url: "https://first.example.com" }));
      expect(await fs.readFile(`${configPath}.bak`, "utf8")).toBe(lastGood);

      await fs.writeFile(configPath, blank, "utf8");
      await config.replaceConfig({ settings: { title: "Imported" }, apps: [], bookmarks: [] });
      expect(await fs.readFile(`${configPath}.bak`, "utf8")).toBe(lastGood);
    }
  );
});

describe("reorderApps", () => {
  async function seedThree() {
    const a = await config.createApp(appInput({ name: "A", subtitle: "", url: "https://a.com", icon: "" }));
    const b = await config.createApp(appInput({ name: "B", subtitle: "", url: "https://b.com", icon: "" }));
    const c = await config.createApp(appInput({ name: "C", subtitle: "", url: "https://c.com", icon: "" }));
    return { a, b, c };
  }

  it("reorders apps to match the given id order", async () => {
    const { a, b, c } = await seedThree();
    const result = await config.reorderApps([c.id, a.id, b.id]);
    expect(result.map((x) => x.name)).toEqual(["C", "A", "B"]);
  });

  it("appends unlisted items and ignores unknown ids", async () => {
    const { b } = await seedThree();
    // Only mention b (plus a bogus id); a and c should be kept, appended in order.
    const result = await config.reorderApps([b.id, "does-not-exist"]);
    expect(result.map((x) => x.name)).toEqual(["B", "A", "C"]);
    expect(result).toHaveLength(3);
  });
});

describe("groups (#299)", () => {
  const bm = (groupName: string, name: string) =>
    config.createBookmark(bookmarkInput({ groupName, name, url: `https://${name.toLowerCase()}.example.com` }));

  it("creates a group the first time a form names it, and reuses it by name in any case", async () => {
    const a = await bm("Media", "Plex");
    const b = await bm("  media ", "Jellyfin");
    expect(a.group).toBe("media");
    expect(b.group).toBe("media");
    const app = await config.createApp(appInput({ name: "Sonarr", url: "https://sonarr.example.com", groupName: "Media" }));
    expect(app.group).toBe("media");
    const none = await config.createApp(appInput({ name: "Solo", url: "https://solo.example.com" }));
    expect(none.group).toBe("");
    expect((await config.readConfigInternal()).groups).toEqual([{ id: "media", name: "Media" }]);
  });

  it("keeps a new name's id unique", async () => {
    await bm("Media", "Plex");
    await config.replaceGroups([{ id: "media", name: "Films" }]);
    const b = await bm("Media", "Jellyfin");
    expect(b.group).toBe("media-2");
  });

  it("renames and reorders without touching the items", async () => {
    await bm("Dev", "GitHub");
    await bm("Media", "Plex");
    const result = await config.replaceGroups([
      { id: "media", name: "Streaming" },
      { id: "dev", name: "Dev" },
    ]);
    expect(result.groups).toEqual([
      { id: "media", name: "Streaming" },
      { id: "dev", name: "Dev" },
    ]);
    expect(result.bookmarks.map((b) => b.group)).toEqual(["dev", "media"]);
  });

  it("merges a group renamed onto another's name into the earlier one, filters included", async () => {
    await bm("Dev", "GitHub");
    await bm("Media", "Plex");
    await config.updateApp(
      (await config.createApp(appInput({ name: "Gitea", url: "https://gitea.example.com", groupName: "Media" }))).id,
      {}
    );
    await config.replaceWidgets([
      newInstance("greeting", "greeting"),
      { ...newInstance("apps", "media-apps"), filter: { group: "media", tag: "", private: "any" } },
    ]);
    const result = await config.replaceGroups([
      { id: "dev", name: "Dev" },
      { id: "media", name: "dev" },
    ]);
    expect(result.groups).toEqual([{ id: "dev", name: "Dev" }]);
    expect(result.bookmarks.every((b) => b.group === "dev")).toBe(true);
    expect(result.apps[0].group).toBe("dev");
    const stored = await config.readConfigInternal();
    const media = stored.widgets.find((w) => w.id === "media-apps");
    expect(media?.type === "apps" && media.filter.group).toBe("dev");
  });

  it("deletes only an unused group", async () => {
    await bm("Dev", "GitHub");
    await expect(config.replaceGroups([])).rejects.toBeInstanceOf(config.GroupInUseError);
    await config.replaceGroups([{ id: "dev", name: "Dev" }, { id: "spare", name: "Spare" }]);
    const result = await config.replaceGroups([{ id: "dev", name: "Dev" }]);
    expect(result.groups.map((g) => g.id)).toEqual(["dev"]);
  });

  it("bulk-moves and tags apps", async () => {
    const a = await config.createApp(appInput({ name: "A", url: "https://a.example.com", tags: ["x"] }));
    const b = await config.createApp(appInput({ name: "B", url: "https://b.example.com" }));
    const moved = await config.bulkUpdateApps({ ids: [a.id, b.id, "gone"], groupName: "Infra" });
    expect(moved.apps.map((x) => x.group)).toEqual(["infra", "infra"]);
    expect(moved.groups).toEqual([{ id: "infra", name: "Infra" }]);
    const tagged = await config.bulkUpdateApps({ ids: [a.id], addTags: ["X", "y"] });
    expect(tagged.apps[0].tags).toEqual(["x", "y"]);
    const out = await config.bulkUpdateApps({ ids: [b.id], groupName: "" });
    expect(out.apps[1].group).toBe("");
  });

  it("bulk-changes who sees apps and bookmarks (#594)", async () => {
    const a = await config.createApp(appInput({ name: "A", url: "https://a.example.com" }));
    const b = await config.createApp(appInput({ name: "B", url: "https://b.example.com" }));
    const shared = await config.bulkUpdateApps({ ids: [a.id, b.id], private: true, audience: { groups: ["family"] } });
    expect(shared.apps.map((x) => [x.private, x.audience])).toEqual([
      [true, { groups: ["family"] }],
      [true, { groups: ["family"] }],
    ]);
    // Admins only: private, the audience cleared.
    const adminsOnly = await config.bulkUpdateApps({ ids: [a.id], private: true, audience: null });
    expect(adminsOnly.apps[0]).toMatchObject({ private: true });
    expect(adminsOnly.apps[0].audience).toBeUndefined();
    // Everyone: no longer private, and no audience left behind.
    const open = await config.bulkUpdateApps({ ids: [b.id], private: false });
    expect(open.apps[1].private).toBe(false);
    expect(open.apps[1].audience).toBeUndefined();

    const g = await config.createBookmark(bookmarkInput({ groupName: "Dev", name: "GitHub", url: "https://github.com" }));
    const out = await config.bulkUpdateBookmarks({ ids: [g.id, "gone"], groupName: "Docs", private: true });
    expect(out.bookmarks[0]).toMatchObject({ group: "docs", private: true });
    expect(out.groups.map((x) => x.id)).toContain("docs");
  });

  it("puts apps on boards and takes them off, alone or with another change (#662)", async () => {
    const a = await config.createApp(appInput({ name: "A", url: "https://a.example.com" }));
    const b = await config.createApp(appInput({ name: "B", url: "https://b.example.com", onBoards: false }));
    expect([a.onBoards, b.onBoards]).toEqual([true, false]);
    const off = await config.bulkUpdateApps({ ids: [a.id, b.id], onBoards: false });
    expect(off.apps.map((x) => x.onBoards)).toEqual([false, false]);
    const on = await config.bulkUpdateApps({ ids: [b.id], onBoards: true, groupName: "Infra" });
    expect(on.apps.map((x) => [x.onBoards, x.group])).toEqual([
      [false, ""],
      [true, "infra"],
    ]);
    // Left out, it's left as it is.
    expect((await config.bulkUpdateApps({ ids: [a.id, b.id], addTags: ["x"] })).apps.map((x) => x.onBoards)).toEqual([false, true]);
    const { appsBulkSchema } = await import("./schema");
    expect(appsBulkSchema.safeParse({ ids: ["a"], onBoards: false }).success).toBe(true);
    expect(appsBulkSchema.safeParse({ ids: ["a"] }).success).toBe(false);
  });

  it("bulk-deletes rows and an Undo puts each back where it was (#594)", async () => {
    const made = [];
    for (const name of ["a", "b", "c", "d", "e"]) {
      made.push(await config.createApp(appInput({ name, url: `https://${name}.example.com` })));
    }
    const removed = await config.deleteApps([made[1].id, made[3].id, "gone"]);
    expect(removed.map((r) => [r.item.name, r.index])).toEqual([["b", 1], ["d", 3]]);
    expect((await config.listApps()).map((x) => x.name)).toEqual(["a", "c", "e"]);
    // In either order, and twice (a double-clicked Undo), the list comes back whole.
    await config.restoreApps([...removed].reverse());
    const back = await config.restoreApps(removed);
    expect(back.map((x) => x.name)).toEqual(["a", "b", "c", "d", "e"]);
    expect(back[1].id).toBe(made[1].id);

    const bms = [];
    for (const name of ["x", "y", "z"]) {
      bms.push(await config.createBookmark(bookmarkInput({ groupName: "Dev", name, url: `https://${name}.example.com` })));
    }
    const gone = await config.deleteBookmarks([bms[0].id, bms[2].id]);
    expect((await config.listBookmarks()).map((x) => x.name)).toEqual(["y"]);
    expect((await config.restoreBookmarks(gone)).map((x) => x.name)).toEqual(["x", "y", "z"]);
  });
});

describe("updateBookmark", () => {
  it("throws NotFoundError when updating a non-existent bookmark", async () => {
    await expect(
      config.updateBookmark("missing", { name: "x" })
    ).rejects.toBeInstanceOf(config.NotFoundError);
  });
});

describe("replaceConfig", () => {
  it("leaves the file as it was when the config's own export comes back (#1085)", async () => {
    const file = [
      "# My lab",
      "schemaVersion: 3",
      "settings:",
      "  title: Lab # the name on the tab",
      "apps:",
      "  - id: plex",
      "    name: Plex",
      "    url: https://plex.example.com",
      "    icon: plex",
      "bookmarks: []",
      "",
    ].join("\n");
    await fs.writeFile(configPath, file, "utf8");
    // As a file the app has saved once is: in this build's shape.
    await config.updateSettings(settingsInput({ title: "Lab" }));
    const saved = await fs.readFile(configPath, "utf8");
    // Saved in place, the file is still short, its comments kept.
    expect(saved).toContain("# the name on the tab");
    const exported = JSON.parse(JSON.stringify(await config.readConfigInternal()));
    delete exported.auth;
    await config.replaceConfig(exported);
    const after = await fs.readFile(configPath, "utf8");
    // Beside the accounts, which an import fills in from the instance's own
    // (a file with none gains its founding admin).
    const outsideAuth = (text: string) => text.replace(/^auth:\n(?:[ -].*\n)*/m, "");
    expect(outsideAuth(after)).toBe(outsideAuth(saved));
    expect(after.length).toBeLessThan(saved.length + 600);
    expect((await config.readConfigInternal()).apps.map((a) => a.name)).toEqual(["Plex"]);
  });

  it("validates and replaces the whole config", async () => {
    await config.createApp(appInput({ name: "Old", subtitle: "", url: "https://old.com", icon: "" }));
    const replaced = await config.replaceConfig({
      settings: { title: "Imported" },
      apps: [{ id: "x1", name: "New", subtitle: "", url: "https://new.com", icon: "" }],
      bookmarks: [],
    });
    expect(replaced.settings.title).toBe("Imported");
    expect(replaced.apps.map((a) => a.name)).toEqual(["New"]);

    // Persisted to disk and readable back.
    const reread = await config.readConfigInternal();
    expect(reread.apps.map((a) => a.name)).toEqual(["New"]);
  });

  it("rejects an invalid config", async () => {
    await expect(
      config.replaceConfig({ apps: [{ id: "x", name: "" }] })
    ).rejects.toBeTruthy();
  });

  it("preserves the admin password when importing a config without auth", async () => {
    // An exported backup carries no auth (see stripAuth); importing it must not
    // wipe the password and silently drop the instance to passwordless.
    await config.setPasswordHash("HASH", "SALT");
    const replaced = await config.replaceConfig({
      settings: { title: "Imported" },
      apps: [],
      bookmarks: [],
    });
    expect(replaced.auth).toMatchObject({ passwordHash: "HASH", passwordSalt: "SALT" });

    const reread = await config.readConfigInternal();
    expect(reread.auth).toMatchObject({ passwordHash: "HASH", passwordSalt: "SALT" });
    expect(reread.settings.title).toBe("Imported");
  });

  it("snapshots the pre-import config to a .bak beside the config file", async () => {
    // Seed a distinctive pre-import state, then import over it.
    await config.createApp(appInput({
      name: "PreImport",
      subtitle: "",
      url: "https://pre.example.com",
      icon: "",
    }));
    await config.updateSettings(settingsInput({ title: "Before" }));

    await config.replaceConfig({
      settings: { title: "After" },
      apps: [
        { id: "n1", name: "New", subtitle: "", url: "https://new.com", icon: "" },
      ],
      bookmarks: [],
    });

    // The .bak sits next to config.yaml and parses back to the PRE-import state.
    const bak = YAML.load(await fs.readFile(`${configPath}.bak`, "utf8")) as {
      settings: { title: string };
      apps: { name: string }[];
    };
    expect(bak.settings.title).toBe("Before");
    expect(bak.apps.map((a) => a.name)).toEqual(["PreImport"]);
  });

  it("snapshots the raw pre-import bytes, keeping hand-added keys the schema would strip", async () => {
    // A hand-edited config can carry keys the schema doesn't know; the .bak is
    // the only recovery artifact, so it must preserve them verbatim rather than
    // save a parsed (key-stripped) copy.
    const handEdited = "settings:\n  title: Hand\n  myCustomNote: keep-me\napps: []\nbookmarks: []\n";
    await fs.writeFile(configPath, handEdited, "utf8");
    await config.replaceConfig({ settings: { title: "Imported" }, apps: [], bookmarks: [] });
    // Byte-identical original, unknown key intact.
    expect(await fs.readFile(`${configPath}.bak`, "utf8")).toBe(handEdited);
  });

  it("overwrites the .bak with the config current at the time of each import", async () => {
    await config.replaceConfig({
      settings: { title: "First" },
      apps: [
        { id: "a1", name: "First app", subtitle: "", url: "https://first.com", icon: "" },
      ],
      bookmarks: [],
    });
    // "First" is now the live config; a second import must back THAT up, not the
    // original default that the first import backed up.
    await config.replaceConfig({
      settings: { title: "Second" },
      apps: [
        { id: "a2", name: "Second app", subtitle: "", url: "https://second.com", icon: "" },
      ],
      bookmarks: [],
    });

    const bak = YAML.load(await fs.readFile(`${configPath}.bak`, "utf8")) as {
      settings: { title: string };
      apps: { name: string }[];
    };
    expect(bak.settings.title).toBe("First");
    expect(bak.apps.map((a) => a.name)).toEqual(["First app"]);
  });

  it("ignores any auth carried in an imported file (can't overwrite the password)", async () => {
    // A backup from another instance shouldn't be able to change this one's
    // password; the on-disk credential always wins.
    await config.setPasswordHash("MINE", "MYSALT");
    const replaced = await config.replaceConfig({
      settings: {},
      apps: [],
      bookmarks: [],
      auth: { passwordHash: "THEIRS", passwordSalt: "THEIRSALT" },
    });
    expect(replaced.auth).toMatchObject({ passwordHash: "MINE", passwordSalt: "MYSALT" });
  });
});

describe("stripAuth", () => {
  it("removes the credential from the exported config surface", async () => {
    await config.setPasswordHash("HASH", "SALT");
    const full = await config.readConfigInternal();
    expect(full.auth.passwordHash).toBe("HASH"); // present on disk

    const exported = config.stripAuth(full);
    expect("auth" in exported).toBe(false); // but never exported
    // Everything else still rides along.
    expect(exported.settings.title).toBe("Home");
    expect(exported.apps).toEqual([]);
  });

  it("does not mutate the config it's given", async () => {
    const full = await config.readConfigInternal();
    config.stripAuth(full);
    expect(full.auth).toBeTruthy();
  });
});

describe("write queue serialization", () => {
  it("does not lose writes under concurrent mutations", async () => {
    // Fire many creates without awaiting between them. Without the serializing
    // write queue these read-modify-write cycles would clobber each other and
    // only the last write would survive.
    const creates = Array.from({ length: 10 }, (_, i) =>
      config.createApp(appInput({
        name: `App ${i}`,
        subtitle: "",
        url: `https://app${i}.example.com`,
        icon: "",
      }))
    );
    await Promise.all(creates);

    const apps = await config.listApps();
    expect(apps).toHaveLength(10);
    // All ids should be unique.
    expect(new Set(apps.map((a) => a.id)).size).toBe(10);
  });
});

describe("spendTotpRecoveryCode", () => {
  it("spends a code exactly once, even when two logins race", async () => {
    const codes = [
      { hash: "h1", salt: "s1" },
      { hash: "h2", salt: "s2" },
    ];
    await config.activateTotp(FOUNDING_ACCOUNT_ID, "SECRET", codes);
    const results = await Promise.all([
      config.spendTotpRecoveryCode(FOUNDING_ACCOUNT_ID, "h1"),
      config.spendTotpRecoveryCode(FOUNDING_ACCOUNT_ID, "h1"),
    ]);
    expect(results.sort()).toEqual([false, true]);
    const { auth } = await config.readConfigInternal();
    expect(auth.totp.recoveryCodes.map((c) => c.hash)).toEqual(["h2"]);
    expect(await config.spendTotpRecoveryCode(FOUNDING_ACCOUNT_ID, "nope")).toBe(false);
    await config.disableTotp(FOUNDING_ACCOUNT_ID);
  });
});

// Structural guard for #147: private apps/bookmarks are pre-filtered by
// readPublicConfig (lib/api-auth.ts), so the raw read must stay off public
// surfaces. Every file under app/ that touches readConfigInternal, or
// readConfigSettled, which is the same once the saves in line have landed, is
// pinned here; a new public page or endpoint reaching for it fails this test
// and gets pointed at the safe accessor instead.
describe("readConfigInternal stays off public surfaces", () => {
  const ALLOWED = [
    // Admin-only (proxy-gated) pages and routes.
    // A lighter integration's Open finds the app for it (#755).
    "app/admin/(portal)/integrations/[id]/page.tsx",
    // The admin's layout reads it once for every page under it (#584).
    "app/admin/(portal)/layout.tsx",
    // Its checklist comes with the page, once requireAdminPage has let them in (#1427).
    "app/admin/(portal)/security/page.tsx",
    "app/admin/setup/page.tsx",
    "app/api/account-groups/[id]/route.ts",
    "app/api/account-groups/route.ts",
    "app/api/accounts/[id]/provider/route.ts",
    "app/api/provider-link/route.ts",
    "app/api/permissions/route.ts",
    // An admin's alone (#1404): changes to them that aren't saved, kept for the
    // admin's own session. Reads the accounts and the groups' ids, and answers
    // with what that admin sent.
    "app/api/permissions/preview/route.ts",
    "app/api/accounts/route.ts",
    "app/api/accounts/[id]/password/route.ts",
    "app/api/accounts/[id]/route.ts",
    "app/api/accounts/[id]/sessions/end/route.ts",
    "app/api/accounts/[id]/totp/route.ts",
    "app/api/alerts/test/route.ts",
    // Each alert channel's recent deliveries (#567): admin-only, read once
    // per poll for the check and the channel list alike.
    "app/api/alerts/deliveries/route.ts",
    "app/api/config/route.ts",
    // Putting a backup back (#1338): admin-only, read once for the session
    // and the step-up, before any of the file.
    "app/api/config/restore/route.ts",
    // Going back to a dated copy (#1413): admin-only, read once for the session
    // and the step-up.
    "app/api/config/copies/[name]/route.ts",
    // Admin-only integration snapshot: reads once, then gates on the hash.
    "app/api/monitor/route.ts",
    "app/api/monitor/palette/route.ts",
    "app/api/monitor/palette/request/route.ts",
    // The admin's outbound buttons (#546): admin-only, read once to run one.
    "app/api/monitor/button/route.ts",
    // Waking an app's machine (#546): admin-only, read once to find it.
    "app/api/monitor/wake/route.ts",
    // Services found on the admin's servers (#542): admin-only, read once
    // for the session and the integrations.
    "app/api/monitor/discovery/route.ts",
    // Jellyfin's artwork (#545): admin-only, read once for the session and
    // the integration's key.
    "app/api/monitor/jellyfin/image/route.ts",
    // Plex's artwork (#664), likewise.
    "app/api/monitor/plex/image/route.ts",
    // The MCP endpoint (#547): read once for its switch, the token and the
    // tools; it answers a personal API token only.
    "app/api/mcp/route.ts",
    // An import's merge (#544): admin-only, read once for the session and
    // the step-up.
    "app/api/config/import/route.ts",
    // What needs the admin (#591): admin-only, and read once per poll.
    "app/api/overview/route.ts",
    // Admin-only per-service detail: same read-once-then-gate as the snapshot.
    "app/api/monitor/[id]/route.ts",
    // Admin-only recorded history (#530): reads once to gate, then answers
    // with numbers only.
    "app/api/monitor/[id]/history/route.ts",
    // What a Docker host's containers take (#1445): admin-only, likewise.
    "app/api/monitor/[id]/figures/route.ts",
    // Auth itself: verifies the password / issues the session, and ends it
    // (logout reads `auth` only to verify the token it revokes, #365).
    "app/api/login/route.ts",
    "app/api/logout/route.ts",
    // Signing in through a provider (#504): the provider's settings and the
    // accounts, read to issue a session; and the settings for its card.
    "app/api/auth/oidc/callback/route.ts",
    "app/api/auth/code/route.ts",
    "app/api/auth/forward/route.ts",
    "app/api/auth/oidc/start/route.ts",
    "app/api/auth/providers/route.ts",
    "app/api/auth/passkey/route.ts",
    // An account's own passkeys (#537).
    "app/api/passkeys/[id]/route.ts",
    "app/api/passkeys/options/route.ts",
    "app/api/passkeys/route.ts",
    "app/api/sign-in/route.ts",
    // Personal API tokens (#538): the account's own, or an admin's view.
    "app/api/tokens/[id]/route.ts",
    "app/api/tokens/route.ts",
    // Admin-only security checklist (#367): reads once, then gates on the hash.
    "app/api/security/credentials/route.ts",
    // Deletes an old config copy (#888): admin-only, behind a recent confirmation.
    "app/api/security/old-copies/route.ts",
    "app/api/security/route.ts",
    // Admin-only step-up confirmation (#366): verifies the credentials.
    "app/api/reauth/route.ts",
    // Confirming with a passkey (#676): the account's own passkeys, from
    // `auth`; answers with the browser's options, or ok.
    "app/api/reauth/passkey/options/route.ts",
    "app/api/reauth/passkey/route.ts",
    // Admin-only integrations save: reads `auth` only to tie the actions
    // opt-in to the second factor (#367). Answers with nothing but ok.
    "app/api/integrations/route.ts",
    // The login pages (/login, /admin/login) render components/login/
    // LoginScreen.tsx, which reads `auth` only to pass two booleans (is any
    // admin password configured, #275; is there one account, #450) to the
    // form. Nothing else reaches the client.
    // Admin-only 2FA management: read the current TOTP state before mutating.
    // Admin-only widget and settings saves: read the stored widgets, alert
    // channels and `auth` to tell whether a save re-points where a secret is
    // sent, which needs a recent confirmation (#378).
    "app/api/settings/route.ts",
    "app/api/widgets/route.ts",
    "app/api/widgets/[id]/route.ts",
    // Admin-only board save: reads the stored list to apply a patch (#396).
    "app/api/boards/route.ts",
    // Public, but their shared cache must hold every app; each filters per
    // response via visibleItems (the [id] detail route 404s non-visible ids).
    "app/api/status/route.ts",
    "app/api/status/history/route.ts",
    "app/api/status/history/[id]/route.ts",
    // Public, and each works out who sees which app by readPublicConfig
    // first. Then only what those apps are checked for is read, which that
    // leaves out, to tell which results count (#1342). They answer with
    // figures.
    "app/api/status/uptime/route.ts",
    "app/api/status/badge/[id]/route.ts",
    // Public but token-gated inbound webhooks (#204): needs the unfiltered
    // config to check the per-service token and to read the alert-channel
    // secrets it relays through. It never serializes config back to the caller.
    "app/api/hooks/[service]/route.ts",
    // Admin-only reveal of one inbound-webhook token behind step-up (#382):
    // reads the token the admin's forms only hold a placeholder for.
    "app/api/hooks/token/route.ts",
    // Public but token-gated push pings (#294): matches the per-app token,
    // which only the unfiltered config carries. Answers with no config data.
    "app/api/push/[token]/route.ts",
    // Admin-only, per account (#577, #579): a one-time link for an account,
    // and removing one of its passkeys. Each reads `auth` to find the
    // account, and answers with the link's token or nothing.
    "app/api/accounts/[id]/invite/route.ts",
    "app/api/accounts/[id]/passkeys/[passkeyId]/route.ts",
    // The signed-in account's own display name (#581): reads `auth` to tell
    // who is asking. Answers with the name it was sent.
    "app/api/account/route.ts",
    // Public but token-gated (#579): where a one-time link is opened and
    // used. Each reads `auth` to find the one account the link names, and
    // shows or changes nothing else: the page prints that account's name,
    // the route sets its password.
    "app/api/invites/[token]/route.ts",
    "app/invite/[token]/page.tsx",
    // The Media page's posters (#840): public as the admin chose, gated by
    // canSeeMedia before anything is read. It reads the media settings and
    // the chosen integrations' addresses and keys to fetch with, and
    // answers with image bytes only (lib/media.ts), never the config.
    "app/api/media/libraries/route.ts",
    // Admin only: the entities to pick a card's from (#1233).
    "app/api/integrations/entities/route.ts",
    "app/api/media/poster/[token]/route.ts",
    // The Media page itself (#840), for whoever is looking or a member
    // under View as: gated by canSeeMedia before anything is read, it reads
    // the same settings and integrations, and hands the page only the
    // cards readMediaPage makes (titles, years, dates, poster tokens).
    "components/site-pages/MediaPage.tsx",
    // Admin-only: adds a calendar by its address from the calendar page
    // (#839). Reads the stored widgets to refuse one already there, and
    // `auth` for the recent confirmation saving a calendar's address takes
    // (#378). Answers with the board's name it went on.
    "app/api/calendar/route.ts",
    // Which push checks there are, for their last pings (#1192): an admin's
    // alone, and it answers with times.
    "app/api/apps/pushes/route.ts",
    // The uploaded fonts' list (#1340): an admin's alone, asked before
    // anything is read. Reads `auth` for the accounts' ids, to count the ones
    // that use a font, and answers with the number.
    "app/api/fonts/route.ts",
  ];

  it("only allowlisted files under app/ and the site's pages use the unfiltered read", async () => {
    const appDir = path.join(__dirname, "..", "app");
    // The site's pages (components/site-pages), which app/ and View as both
    // render for whoever is looking.
    const pagesDir = path.join(__dirname, "..", "components", "site-pages");
    const found: string[] = [];
    async function walk(dir: string) {
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(full);
        // Tests aren't served, so they're no surface.
        else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name)) {
          const source = await fs.readFile(full, "utf8");
          if (/readConfig(Internal|Settled)/.test(source)) {
            found.push(path.relative(path.join(__dirname, ".."), full));
          }
        }
      }
    }
    await walk(appDir);
    await walk(pagesDir);
    expect(
      found.sort(),
      "A public surface must read config through readPublicConfig " +
        "(lib/api-auth.ts), which filters private items; extend the " +
        "allowlist only for admin-gated or deliberately unfiltered surfaces."
    ).toEqual([...ALLOWED].sort());
  });
});

// Structural guard for #347: the settings form renders the webhook email
// preview in the browser through lib/webhook-email.ts and
// lib/notification-samples.ts, which stay import-free of Node. lib/alerts.ts
// is the server side of the same feature — nodemailer, secrets, timeouts —
// and must never be pulled into a client component by mistake.
describe("lib/alerts stays out of the components tree", () => {
  it("no file under components/ imports it", async () => {
    const dir = path.join(__dirname, "..", "components");
    const found: string[] = [];
    async function walk(d: string) {
      for (const entry of await fs.readdir(d, { withFileTypes: true })) {
        const full = path.join(d, entry.name);
        if (entry.isDirectory()) await walk(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) {
          const source = await fs.readFile(full, "utf8");
          if (/from\s+["'][^"']*lib\/alerts["']/.test(source)) found.push(path.relative(dir, full));
        }
      }
    }
    await walk(dir);
    expect(found, "Client code renders through lib/webhook-email.ts, not lib/alerts.ts").toEqual([]);
  });
});

// #157: the secrets embedded in settings (calendar credentials, alert
// webhook/SMTP) must be blanked by stripSecrets so readPublicConfig's result is
// safe to serialize, while the server-only getCalendarAuth still yields the real
// values for the home-page fetch.
describe("settings-secret redaction", () => {
  // The calendar is a widget instance since 3.0 (#297).
  const calendar = {
    ...newInstance("calendar", "calendar"),
    url: "https://cal.example.com/private.ics",
    username: "alice",
    password: "cal-secret",
  };
  const withSecrets = {
    alerts: {
      enabled: true,
      confirmations: 2,
      channels: [
        alertChannelSchema.parse({ id: "hook", type: "webhook", url: "https://hooks.example.com/T0/B0/xyz" }),
        alertChannelSchema.parse({
          id: "mail",
          type: "email",
          smtp: {
            host: "smtp.example.com",
            port: 587,
            user: "mailer",
            pass: "smtp-secret",
            from: "alerts@example.com",
            to: "me@example.com",
          },
        }),
      ],
    },
  };
  const channel = (alerts: { channels: { id: string; url: string; smtp: Record<string, unknown> }[] }, id: string) =>
    alerts.channels.find((c) => c.id === id)!;

  it("stripSecrets blanks every credential while keeping non-secret fields", async () => {
    await config.updateSettings(settingsInput(withSecrets));
    await config.replaceWidgets([calendar]);
    await config.replaceIntegrations([
      integrationSchema.parse({ id: "qbittorrent", type: "qbittorrent", url: "http://qbit.lan:8080", username: "admin", password: "qbit-secret" }),
      integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://sonarr.lan:8989", apiKey: "sonarr-secret" }),
    ]);
    const full = await config.readConfigInternal();

    const pub = config.stripSecrets(config.stripAuth(full));
    const pubCal = pub.widgets.find((w) => w.id === "calendar")!;
    expect(pubCal).toMatchObject({ username: "", password: "" });
    expect(channel(pub.settings.alerts, "hook").url).toBe("");
    expect(channel(pub.settings.alerts, "mail").smtp).toMatchObject({ user: "", pass: "", host: "", from: "", to: "" });
    // Integrations (#189, #300): the whole list goes — credentials, URLs
    // (internal topology), even which services are connected.
    expect(pub.integrations).toEqual([]);

    // Non-secret fields survive so the widgets/nav still render and fetch.
    expect(pubCal).toMatchObject({ url: calendar.url });
    expect(pub.settings.alerts.enabled).toBe(true);
    expect(channel(pub.settings.alerts, "mail").smtp.port).toBe(587);

    // Redaction doesn't mutate the source config.
    expect(full.widgets.find((w) => w.id === "calendar")).toMatchObject({ password: "cal-secret" });
    expect(channel(full.settings.alerts, "mail").smtp.pass).toBe("smtp-secret");
    expect(full.integrations.map((i) => i.password || i.apiKey)).toEqual(["qbit-secret", "sonarr-secret"]);
  });

  it("getCalendarAuth still returns the real credentials server-side", async () => {
    await config.replaceWidgets([calendar]);
    expect(await config.getCalendarAuth("calendar")).toEqual({
      username: "alice",
      password: "cal-secret",
    });
    expect(await config.getCalendarAuth("nope")).toEqual({ username: "", password: "" });
  });
});

describe("accounts (#423)", () => {
  it("materialises the list from the legacy fields on the first write and mirrors the founding admin back", async () => {
    await config.setPasswordHash("hash-1", "salt-1");
    let { auth } = await config.readConfigInternal();
    expect(auth.users.map((u) => u.id)).toEqual([FOUNDING_ACCOUNT_ID]);
    expect(auth.users[0]).toMatchObject({ role: "admin", passwordHash: "hash-1", passwordSalt: "salt-1" });
    expect(auth).toMatchObject({ passwordHash: "hash-1", passwordSalt: "salt-1" });
    // Another account's password and second factor leave the legacy fields
    // (the founding admin's, for a 3.0.x rollback) alone.
    await config.addAccount(userSchema.parse({ id: "sam", role: "member" }));
    await expect(config.addAccount(userSchema.parse({ id: "sam" }))).rejects.toThrow(/already exists/);
    await config.setAccountPassword("sam", "hash-sam", "salt-sam");
    await config.activateTotp("sam", "SAMSECRET", []);
    ({ auth } = await config.readConfigInternal());
    expect(auth.users.find((u) => u.id === "sam")).toMatchObject({
      passwordHash: "hash-sam",
      passwordSalt: "salt-sam",
      totp: { enabled: true, secret: "SAMSECRET" },
    });
    expect(auth).toMatchObject({ passwordHash: "hash-1", passwordSalt: "salt-1" });
    expect(auth.totp.enabled).toBe(false);
    expect(auth.users[0].totp.enabled).toBe(false);
    await expect(config.setAccountPassword("nobody", "h", "s")).rejects.toThrow(/No account/);
  });
});

describe("a board's kiosk view (#649)", () => {
  it("is kept by a board save that leaves it out, and stored only when ambient", async () => {
    await config.replaceBoards([{ id: "home", name: "Home", visibility: "public", kiosk: "ambient" }]);
    expect((await config.readConfigInternal()).boards[0].kiosk).toBe("ambient");
    await config.replaceBoards([{ id: "home", name: "Home", visibility: "public" }]);
    expect((await config.readConfigInternal()).boards[0].kiosk).toBe("ambient");
    await config.replaceBoards([{ id: "home", name: "Home", visibility: "public", kiosk: "layout" }]);
    expect((await config.readConfigInternal()).boards[0]).not.toHaveProperty("kiosk");
  });
  it("reads a word it doesn't know as laid out, keeping the board", () => {
    const board = boardSchema.parse({ id: "hall", kiosk: "Ambiant" });
    expect(board.id).toBe("hall");
    expect(board.kiosk).toBeUndefined();
    expect(boardSchema.parse({ id: "hall", kiosk: "ambient" }).kiosk).toBe("ambient");
  });
});

describe("an item's audience (#423)", () => {
  it("is kept by a board save that leaves it out, cleared by null or an empty one", async () => {
    await config.replaceBoards([{ id: "home", name: "Home", visibility: "private", audience: { users: ["sam"] } }]);
    expect((await config.readConfigInternal()).boards[0].audience).toEqual({ users: ["sam"] });
    await config.replaceBoards([{ id: "home", name: "Home", visibility: "private" }]);
    expect((await config.readConfigInternal()).boards[0].audience).toEqual({ users: ["sam"] });
    await config.replaceBoards([{ id: "home", name: "Home", visibility: "private", audience: { users: [], groups: [] } }]);
    expect((await config.readConfigInternal()).boards[0].audience).toBeUndefined();
    await config.replaceBoards([{ id: "home", name: "Home", visibility: "private", audience: { groups: ["family"] } }]);
    await config.replaceBoards([{ id: "home", name: "Home", visibility: "private", audience: null }]);
    expect((await config.readConfigInternal()).boards[0].audience).toBeUndefined();
  });
  it("is stored with an app or bookmark, and dropped by a null update", async () => {
    const app = await config.createApp({
      name: "A", subtitle: "", url: "http://a", icon: "", expectStatus: "", checkType: "http", keyword: "", jsonQuery: "",
      monitor: false, private: true, groupName: "", tags: [], audience: { users: ["sam"] },
    } as never);
    expect(app.audience).toEqual({ users: ["sam"] });
    expect((await config.updateApp(app.id, { audience: null })).audience).toBeUndefined();
    expect((await config.updateApp(app.id, { audience: { groups: ["family"] } })).audience).toEqual({ groups: ["family"] });
    const bookmark = await config.createBookmark({ name: "B", url: "http://b", icon: "", private: true, groupName: "Links", audience: null });
    expect("audience" in bookmark).toBe(false);
    expect((await config.updateBookmark(bookmark.id, { audience: { users: ["kim"] } })).audience).toEqual({ users: ["kim"] });
    expect((await config.updateBookmark(bookmark.id, { audience: null })).audience).toBeUndefined();
  });
});

// The Media page's feeds (#840) name integrations by id, and a new
// integration can be given a removed one's: an id that names nothing is
// never stored, whether a settings save, a restore or the file sends it.
describe("the Media page's feeds", () => {
  const plex = { id: "plex", type: "plex", url: "http://plex.lan", apiKey: "k" };
  const sonarr = { id: "sonarr", type: "sonarr", url: "http://sonarr.lan", apiKey: "k" };
  const feeds = async () => (await config.readConfigInternal()).settings.media.integrations;

  // #1148: left in the file, it waited for a new integration of its id, whose
  // save then rewrote the file without its comments.
  it("takes an id a hand edit left behind out of the file at the next save, comments kept", async () => {
    const text = [
      "# My lab",
      "schemaVersion: 3",
      "integrations:",
      "  - id: sonarr",
      "    type: sonarr",
      "    name: Sonarr # the big one",
      "    url: http://sonarr.lan",
      "  - id: jellyfin",
      "    type: jellyfin",
      "    url: http://jellyfin.lan",
      "settings:",
      "  integrationOrder: [plex, sonarr]",
      "  media:",
      "    enabled: true",
      "    # what feeds it",
      "    integrations:",
      "      - plex # the old one",
      "      - jellyfin # living room",
      "      - sonarr # shows",
      "",
    ].join("\n");
    await fs.writeFile(configPath, text, "utf8");
    await config.createApp(appInput({ name: "Added", url: "https://added.test" }));
    const saved = await fs.readFile(configPath, "utf8");
    for (const c of ["# My lab", "# the big one", "# what feeds it"]) expect(saved).toContain(c);
    expect((YAML.load(saved) as { settings: { media: { integrations: string[] }; integrationOrder: string[] } }).settings).toMatchObject({
      integrationOrder: ["sonarr"],
      media: { integrations: ["jellyfin", "sonarr"] },
    });
    expect(saved).toContain("- jellyfin # living room");
    expect(saved).toContain("- sonarr # shows");
    expect(saved).not.toContain("plex");
  });

  it("leaves the id of an integration whose row has a mistake in it", async () => {
    const text = [
      "schemaVersion: 3",
      "integrations:",
      "  - id: sonarr",
      "    type: sonar",
      "    url: http://sonarr.lan",
      "settings:",
      "  integrationOrder: [sonarr]",
      "",
    ].join("\n");
    await fs.writeFile(configPath, text, "utf8");
    await config.createApp(appInput({ name: "Added", url: "https://added.test" }));
    const saved = await fs.readFile(configPath, "utf8");
    expect(saved).toContain("type: sonar\n");
    expect(saved).toContain("integrationOrder: [ sonarr ]");
  });

  // Its figures are back once the row is right.
  it("leaves the figures of an app that names one, whichever app is edited", async () => {
    const text = (type: string) =>
      [
        "schemaVersion: 3",
        "integrations:",
        `  - { id: sonarr, type: ${type}, url: http://sonarr.lan }`,
        "groups: [{ id: g, name: G }]",
        "apps:",
        "  - { id: a, name: A, url: http://a.lan, group: g }",
        "  - { id: tv, name: TV, url: http://tv.lan, group: g, integration: sonarr, figures: [upcoming], figuresFor: members }",
        "",
      ].join("\n");
    await fs.writeFile(configPath, text("sonar"), "utf8");
    await config.updateApp("a", { name: "Another" });
    await config.updateApp("tv", { name: "Shows" });
    const saved = await fs.readFile(configPath, "utf8");
    expect(saved).toContain("{ id: tv, name: Shows, url: http://tv.lan, group: g, integration: sonarr, figures: [ upcoming ], figuresFor: members }");
    // One the admin gives it instead takes their place.
    await config.updateApp("tv", { integration: "plex", figures: ["streams"], figuresFor: "admin" });
    expect(await fs.readFile(configPath, "utf8")).not.toContain("upcoming");
    // And nothing naming no row at all is kept.
    await fs.writeFile(configPath, text("sonar").replace(/^  - \{ id: sonarr.*$/m, "  []"), "utf8");
    await config.updateApp("a", { name: "Another" });
    expect(await fs.readFile(configPath, "utf8")).not.toMatch(/integration: |figures/);
  });

  it("says a word for an app's figures it doesn't know, and keeps it in the file", async () => {
    await fs.writeFile(
      configPath,
      "schemaVersion: 3\ngroups: [{ id: g, name: G }]\nintegrations: [{ id: plex, type: plex, url: http://p.lan }]\napps:\n  - { id: tv, name: TV, url: http://tv.lan, group: g, integration: plex, figures: streams, figuresFor: member }\n",
      "utf8"
    );
    expect((await config.unreadConfigEntries()).map((e) => e.what)).toEqual(['app "tv".figures', 'app "tv".figuresFor']);
    await config.updateApp("tv", { name: "Shows" });
    expect(await fs.readFile(configPath, "utf8")).toContain("figures: streams, figuresFor: member");
  });

  it("drops a removed integration a settings save sends back", async () => {
    await fs.writeFile(configPath, YAML.dump({ integrations: [sonarr] }), "utf8");
    await config.updateSettings(settingsInput({ media: { enabled: true, who: "everyone", integrations: ["plex", "sonarr"] } }));
    expect(await feeds()).toEqual(["sonarr"]);
    expect(await fs.readFile(configPath, "utf8")).not.toMatch(/- plex/);
  });

  it("drops one that names nothing when the file is read, or a backup restored", async () => {
    await fs.writeFile(configPath, YAML.dump({ integrations: [sonarr], settings: { media: { enabled: true, integrations: ["plex", "sonarr"] } } }), "utf8");
    expect(await feeds()).toEqual(["sonarr"]);
    await config.replaceConfig({ integrations: [sonarr], settings: { media: { enabled: true, integrations: ["sonarr", "gone"] } } });
    expect(await feeds()).toEqual(["sonarr"]);
  });

  it("keeps the ones that are there", async () => {
    await fs.writeFile(configPath, YAML.dump({ integrations: [plex, sonarr] }), "utf8");
    await config.updateSettings(settingsInput({ media: { integrations: ["plex", "sonarr"] } }));
    expect(await feeds()).toEqual(["plex", "sonarr"]);
  });
});
