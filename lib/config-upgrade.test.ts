import { describe, it, expect, beforeAll, beforeEach } from "vitest";
import fs from "fs/promises";
import os from "os";
import path from "path";
import * as YAML from "js-yaml";
import { migrateConfig } from "./config-migrate";
import { summarizeUpgrade } from "./config/upgrade";
import {
  CONFIG_SCHEMA_VERSION,
  configSchema,
  MAX_API_WIDGETS,
  MAX_FEED_CARDS,
  MAX_GROUPS,
  MAX_WIDGET_INSTANCES,
} from "./schema";

// The whole 2.x → 3.0 upgrade (#306) against configs as users of 2.0, 2.5,
// 2.10 and 2.13 would have them (lib/__fixtures__, each checked against its
// own release's schema when it was written). What a fixture holds is read
// from the fixture itself, so the checks hold however it's extended.
const FIXTURES = ["2.0", "2.5", "2.10", "2.13"];
const fixturePath = (v: string) => path.join(__dirname, "__fixtures__", `config-${v}.yaml`);

type Raw = Record<string, unknown>;
const rec = (v: unknown): Raw => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Raw) : {});
const list = (v: unknown): Raw[] => (Array.isArray(v) ? v.map(rec) : []);

describe.each(FIXTURES)("upgrading a %s config", (version) => {
  let text: string;
  let before: Raw;
  let after: ReturnType<typeof configSchema.parse>;

  beforeAll(async () => {
    text = await fs.readFile(fixturePath(version), "utf8");
    before = rec(YAML.load(text));
    const migrated = migrateConfig(before);
    expect(migrated.changed).toBe(true);
    // Strict: what the upgrade saves must be a valid 3.0 config outright.
    after = configSchema.parse(migrated.value);
  });

  it("lands on the current schema, with a home board and nothing left in 2.x keys", () => {
    expect(after.schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
    expect(after.boards.length).toBeGreaterThanOrEqual(1);
    const settings = rec(after.settings);
    for (const key of ["notes", "countdown", "worldClocks", "systemStats", "calendar", "feeds", "feed", "integrations", "components"])
      expect(settings, key).not.toHaveProperty(key);
    expect(rec(settings.layout)).not.toHaveProperty("sections");
  });

  it("keeps every app and bookmark, each bookmark in the group its category became", () => {
    const apps = list(before.apps);
    const bookmarks = list(before.bookmarks);
    expect(after.apps.map((a) => a.id)).toEqual(apps.map((a) => a.id));
    expect(after.bookmarks.map((b) => b.id)).toEqual(bookmarks.map((b) => b.id));
    const groupName = new Map(after.groups.map((g) => [g.id, g.name]));
    bookmarks.forEach((b, i) => {
      if (typeof b.category === "string" && b.category.trim())
        expect(groupName.get(after.bookmarks[i].group), String(b.name)).toBe(b.category.trim());
    });
  });

  it("carries each widget's content into an instance", () => {
    const settings = rec(before.settings);
    const ofType = (type: string) => after.widgets.filter((w) => w.type === type);
    const notes = rec(settings.notes);
    if (typeof notes.content === "string" && notes.content)
      expect(ofType("notes").map((w) => (w as { content: string }).content)).toContain(notes.content);
    const calendar = rec(settings.calendar);
    if (typeof calendar.url === "string" && calendar.url)
      expect(ofType("calendar")).toEqual(
        expect.arrayContaining([expect.objectContaining({ url: calendar.url })])
      );
    const countdown = list(rec(settings.countdown).items ?? rec(settings.countdown).dates);
    if (countdown.length) expect(ofType("countdown").length).toBeGreaterThan(0);
    const feedUrls = [
      ...list(settings.feeds).flatMap((f) => (Array.isArray(f.urls) ? f.urls : [f.url])),
      ...(typeof rec(settings.feed).url === "string" ? [rec(settings.feed).url] : []),
      ...(Array.isArray(rec(settings.feed).urls) ? (rec(settings.feed).urls as unknown[]) : []),
    ].filter((u): u is string => typeof u === "string" && u.trim() !== "");
    const migratedUrls = ofType("feed").flatMap((w) => (w as { urls: string[] }).urls);
    for (const url of feedUrls) expect(migratedUrls).toContain(url);
  });

  it("keeps each integration that was set up, with its address and key", () => {
    const old = rec(rec(before.settings).integrations);
    for (const [service, v] of Object.entries(old)) {
      const cfg = rec(v);
      const setUp = cfg.enabled === true || (typeof cfg.url === "string" && cfg.url.trim() !== "");
      if (!setUp) continue;
      const kept = after.integrations.find((i) => i.id === service);
      expect(kept, service).toBeDefined();
      expect(kept!.url).toBe(cfg.url ?? "");
      // Off unless it was switched on: 2.x read a missing switch as off.
      expect(kept!.enabled, service).toBe(cfg.enabled === true);
      if (typeof cfg.apiKey === "string") expect(kept!.apiKey).toBe(cfg.apiKey);
    }
  });

  it("shows what the 2.x home page showed", () => {
    const rows = list(rec(rec(before.settings).layout).sections);
    const home = after.boards[0].layout.sections;
    const byId = new Map(after.widgets.map((w) => [w.id, w]));
    // Every row names a widget that exists.
    for (const row of home) expect(byId.has(row.widget), row.widget).toBe(true);
    // A row shown in 2.x is shown in 3.0 (feed rows by instance, the rest by type).
    for (const row of rows) {
      if (row.hidden === true || typeof row.id !== "string") continue;
      // The search bar is the site bar's now, on every page (#640).
      if (row.id === "search") continue;
      const shown = home.some((r) => !r.hidden && (r.widget === row.id || byId.get(r.widget)?.type === row.id));
      expect(shown, `row ${row.id}`).toBe(true);
    }
  });

  it("leaves no 2.x on/off switch on the feed and calendar widgets", () => {
    const migrated = migrateConfig(before).value as Raw;
    for (const w of list(migrated.widgets))
      if (w.type === "feed" || w.type === "calendar") expect(w, String(w.id)).not.toHaveProperty("enabled");
  });

  it("folds the original alert webhook and email into the channel list (#320)", () => {
    const old = rec(rec(before.settings).alerts);
    const alerts = rec(after.settings.alerts);
    for (const key of ["webhookUrl", "webhookEnabled", "type", "email", "notifyOnRecovery"])
      expect(alerts, key).not.toHaveProperty(key);
    const byId = new Map(after.settings.alerts.channels.map((c) => [c.id, c]));
    const url = typeof old.webhookUrl === "string" ? old.webhookUrl.trim() : "";
    if (url)
      expect(byId.get("webhook")).toMatchObject({
        type: "webhook",
        url,
        enabled: old.webhookEnabled !== false,
        onRecovery: old.notifyOnRecovery !== false,
      });
    const email = rec(old.email);
    if (typeof email.host === "string" && email.host)
      expect(byId.get("email")).toMatchObject({ type: "email", enabled: email.enabled === true, smtp: { host: email.host } });
    // The channels it already had come after, unchanged in order.
    const had = list(old.channels).map((c) => c.id);
    expect(after.settings.alerts.channels.map((c) => c.id).filter((id) => had.includes(id))).toEqual(had);
  });

  it("is done once: a second pass changes nothing", () => {
    expect(migrateConfig(after).changed).toBe(false);
  });
});

// The banner's and the log line's summary (#306): the categories past the
// group limit that didn't become groups are named (#403).
describe("the upgrade summary", () => {
  it("names the bookmark categories past MAX_GROUPS, and none otherwise", () => {
    const bookmarks = Array.from({ length: MAX_GROUPS + 2 }, (_, n) => ({
      id: `b${n}`,
      category: n === MAX_GROUPS ? " Spaced out " : `Category ${n + 1}`,
      name: `B${n}`,
      url: "https://x.com",
    }));
    const before = { schemaVersion: 2, settings: {}, bookmarks };
    const summary = summarizeUpgrade(before, migrateConfig(before).value);
    expect(summary.groups).toBe(MAX_GROUPS);
    expect(summary.skippedCategories).toEqual(["Spaced out", `Category ${MAX_GROUPS + 2}`]);

    const few = { schemaVersion: 2, settings: {}, bookmarks: bookmarks.slice(0, 3) };
    expect(summarizeUpgrade(few, migrateConfig(few).value)).toMatchObject({ groups: 3, skippedCategories: [] });
  });

  it("names the feed cards and API widgets past their caps, and none otherwise (#426)", () => {
    const feeds = Array.from({ length: MAX_FEED_CARDS + 2 }, (_, n) => ({
      id: `feed-${n + 1}`,
      enabled: true,
      urls: ["https://x.test/feed"],
    }));
    const before = { schemaVersion: 2, settings: { feeds } };
    expect(summarizeUpgrade(before, migrateConfig(before).value).widgetsPastCap).toEqual([
      { label: "RSS feed cards", max: MAX_FEED_CARDS, ids: [`feed-${MAX_FEED_CARDS + 1}`, `feed-${MAX_FEED_CARDS + 2}`] },
    ]);
    // 2.x had no API widgets; a 3.0 pre-release file's are named the same way.
    const api = Array.from({ length: MAX_API_WIDGETS + 1 }, (_, n) => ({ id: `api-${n + 1}`, type: "api" }));
    const pre = { schemaVersion: 2, settings: {}, widgets: api };
    expect(summarizeUpgrade(pre, migrateConfig(pre).value).widgetsPastCap).toEqual([
      { label: "API widgets", max: MAX_API_WIDGETS, ids: [`api-${MAX_API_WIDGETS + 1}`] },
    ]);
    const few = { schemaVersion: 2, settings: { feeds: feeds.slice(0, 3) } };
    expect(summarizeUpgrade(few, migrateConfig(few).value).widgetsPastCap).toEqual([]);
    // Rows the stored read drops (of an unknown type) don't count toward the
    // cap on the whole list, nor get named past it (#443).
    const odd = Array.from({ length: 5 }, (_, n) => ({ id: `gone-${n + 1}`, type: "no-such-widget" }));
    const notes = Array.from({ length: MAX_WIDGET_INSTANCES + 1 }, (_, n) => ({ id: `note-${n + 1}`, type: "notes" }));
    const mixed = { schemaVersion: 2, settings: {}, widgets: [...odd, ...notes] };
    expect(summarizeUpgrade(mixed, migrateConfig(mixed).value).widgetsPastCap).toEqual([
      { label: "widgets", max: MAX_WIDGET_INSTANCES, ids: [`note-${MAX_WIDGET_INSTANCES + 1}`] },
    ]);
  });

  it("names the widgets past the cap on the whole list, ahead of those past a kind's (#438)", () => {
    // A 2.x file with enough feed cards that, with the stock widgets, the
    // whole list runs past MAX_WIDGET_INSTANCES too.
    const feeds = Array.from({ length: MAX_WIDGET_INSTANCES }, (_, n) => ({
      id: `feed-${n + 1}`,
      enabled: true,
      urls: ["https://x.test/feed"],
    }));
    const before = { schemaVersion: 2, settings: { feeds } };
    const after = migrateConfig(before).value;
    const ids = list(rec(after).widgets).map((w) => w.id);
    expect(ids.length).toBeGreaterThan(MAX_WIDGET_INSTANCES);
    expect(summarizeUpgrade(before, after).widgetsPastCap).toEqual([
      { label: "widgets", max: MAX_WIDGET_INSTANCES, ids: ids.slice(MAX_WIDGET_INSTANCES) },
      { label: "RSS feed cards", max: MAX_FEED_CARDS, ids: feeds.slice(MAX_FEED_CARDS).map((f) => f.id) },
    ]);
    // A 3.0 pre-release file past the cap with no kind over its own.
    const notes = Array.from({ length: MAX_WIDGET_INSTANCES + 1 }, (_, n) => ({ id: `note-${n + 1}`, type: "notes" }));
    const pre = { schemaVersion: 2, settings: {}, widgets: notes };
    expect(summarizeUpgrade(pre, migrateConfig(pre).value).widgetsPastCap).toEqual([
      { label: "widgets", max: MAX_WIDGET_INSTANCES, ids: [`note-${MAX_WIDGET_INSTANCES + 1}`] },
    ]);
  });
});

// The settings the upgrade moves to a new place (#306). A comment on one of
// them doesn't follow it — the writer keeps comments by where a key sits, and
// these keys go away — so it lives on in config.v2.bak.yaml only.
const MOVED = new Set([
  "feeds", "feed", "notes", "countdown", "worldClocks", "systemStats", "calendar", "integrations", "components", "sections",
  // The original alert keys, folded into alerts.channels (#320).
  "webhookUrl", "webhookEnabled", "type", "email", "notifyOnRecovery",
]);

// The full-line comments of a YAML text, but for those on (or inside) a moved
// key: each comment belongs to the next key line, at that line's path.
function commentsOnStayingKeys(text: string): string[] {
  const lines = text.split("\n");
  const keep: string[] = [];
  const stack: { indent: number; key: string }[] = [];
  const keyLine = /^(\s*)(?:- )?([A-Za-z0-9_]+):/;
  for (let i = 0; i < lines.length; i++) {
    const m = keyLine.exec(lines[i]);
    if (m) {
      const indent = m[1].length;
      while (stack.length && stack[stack.length - 1].indent >= indent) stack.pop();
      stack.push({ indent, key: m[2] });
      continue;
    }
    if (!/^\s*#/.test(lines[i])) continue;
    // The path of the next key line, given the stack as it stands.
    const next = lines.slice(i + 1).find((l) => keyLine.test(l));
    const path = [...stack];
    if (next) {
      const n = keyLine.exec(next)!;
      while (path.length && path[path.length - 1].indent >= n[1].length) path.pop();
      path.push({ indent: n[1].length, key: n[2] });
    }
    if (!path.some((p) => MOVED.has(p.key))) keep.push(lines[i].trim());
  }
  return keep;
}

// Through the store, as on a real first start: the comments survive the save.
describe("upgrading through the store", () => {
  let configPath: string;
  let config: typeof import("./config");

  beforeAll(async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "ctrlcenter-upgrade-"));
    configPath = path.join(dir, "config.yaml");
    process.env.CONFIG_PATH = configPath;
    config = await import("./config");
  });
  beforeEach(async () => {
    for (const f of ["config.v2.bak.yaml", "upgrade-notice.json", "config.yaml.bak"])
      await fs.rm(path.join(path.dirname(configPath), f), { force: true });
  });

  it.each(FIXTURES)("keeps the %s file's comments on what stays, and its backup verbatim", async (version) => {
    const text = await fs.readFile(fixturePath(version), "utf8");
    await fs.writeFile(configPath, text, "utf8");
    await config.readConfigInternal();
    const saved = await fs.readFile(configPath, "utf8");
    const comments = commentsOnStayingKeys(text);
    expect(comments.length).toBeGreaterThan(0);
    for (const c of comments) expect(saved, c).toContain(c);
    expect(rec(YAML.load(saved)).schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
    expect(await fs.readFile(path.join(path.dirname(configPath), "config.v2.bak.yaml"), "utf8")).toBe(text);
  });

  it("treats an empty config.yaml as a new install: no backup, no banner, setup still to do", async () => {
    await fs.writeFile(configPath, "", "utf8");
    const cfg = await config.readConfigInternal();
    expect(cfg.settings.setupComplete).toBe(false);
    // As one with no file at all (#1421).
    expect(cfg.settings.hideFromSearchEngines).toBe(true);
    const dir = path.dirname(configPath);
    await expect(fs.access(path.join(dir, "config.v2.bak.yaml"))).rejects.toThrow();
    await expect(fs.access(path.join(dir, "upgrade-notice.json"))).rejects.toThrow();
  });
});
