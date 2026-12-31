import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import * as YAML from "js-yaml";
import { openHome, RELEASES } from "../__fixtures__/open";
import type { Config } from "../schema";

// Going back to a dated copy (#1413): what's in it comes back, what decides
// who gets in stays as it is now, and what's said beforehand is what's done.

let home: ReturnType<typeof openHome>;
let config: typeof import("../config");
let store: typeof import("./store");
let warn: ReturnType<typeof vi.spyOn>;

const open = async (release: string, text?: string) => {
  home = openHome(release);
  if (text !== undefined) await fs.writeFile(home.at("config.yaml"), text);
  config = await import("../config");
  store = await import("./store");
  const { log } = await import("../log");
  warn = vi.spyOn(log, "warn").mockImplementation(() => {});
  vi.spyOn(log, "info").mockImplementation(() => {});
};
afterEach(() => {
  vi.restoreAllMocks();
  home.close();
});

const text = () => fs.readFile(home.at("config.yaml"), "utf8");
const authOf = (raw: string) => (YAML.load(raw) as { auth?: unknown }).auth;
let made = 0;
// A copy with a name of its own, as if it had been kept then.
const copy = async (raw: string) => {
  const name = `2026-12-01T09-00-00-${String(++made).padStart(3, "0")}Z.before-save.yaml`;
  await fs.mkdir(home.at("config-copies"), { recursive: true });
  await fs.writeFile(path.join(home.at("config-copies"), name), raw);
  return name;
};
const goBackTo = async (name: string) => {
  const { changes, seen } = await config.previewCopy(name);
  return { changes, ...(await config.restoreCopy(name, seen)) };
};
const edit = (fn: (c: Config) => void) => store.mutate(fn);

// Each goes back on a full home's file several times over, a few hundred
// milliseconds a time here and twice that on GitHub's machines.
vi.setConfig({ testTimeout: 30_000 });

describe("going back to a copy", () => {
  beforeEach(() => open("3.10"));

  it("puts back what changed since, comments and all, and can be undone", async () => {
    const then = `# my own notes\n${await text()}`;
    await fs.writeFile(home.at("config.yaml"), then);
    const was = await config.readConfigInternal();
    await edit((c) => {
      c.settings.title = "Renamed";
      c.apps = c.apps.slice(1);
      c.bookmarks.push({ ...c.bookmarks[0], id: "new", name: "Added since" });
    });
    const since = await text();

    const { changes, kept } = await goBackTo(await copy(then));
    expect(changes.back).toEqual([{ what: "Apps", names: [was.apps[0].name] }]);
    expect(changes.gone).toEqual([{ what: "Bookmarks", names: ["Added since"] }]);
    expect(changes.changed).toEqual([{ what: "Settings", names: ["Page title"] }]);
    expect(await text()).toBe(then);
    expect(kept).toMatch(/\.before-restore\.yaml$/);

    // What was there before is the newest copy, and going back to that undoes it.
    const [newest] = await config.listConfigCopies();
    expect(newest).toMatchObject({ before: "restore", state: "ok" });
    const undo = await goBackTo(newest.name);
    expect(undo.changes.gone).toEqual([{ what: "Apps", names: [was.apps[0].name] }]);
    expect(await text()).toBe(since);
  });

  it("leaves the accounts, what they sign in with, the groups and the permission sets as they are now", async () => {
    const then = await text();
    const now = await config.readConfigInternal();
    const member = now.auth.users.find((u) => u.role === "member")!;
    const other = now.auth.users.find((u) => u.id !== member.id && u.id !== "admin")!;
    await config.setAccountPassword("admin", "new-hash", "new-salt");
    await config.updatePermissions({ everyone: { take: ["counts", "calendarPage", "mediaPage"] }, members: { take: ["playing", "health"] } } as never);
    await edit((c) => {
      // One removed, one demoted and with another password; a group is gone.
      c.auth.users = c.auth.users.filter((u) => u.id !== member.id).map((u) => (u.id === other.id ? { ...u, role: "member", enabled: false, passwordHash: "their-new-hash" } : u));
      c.settings.signIn = { ...c.settings.signIn, oidc: { ...c.settings.signIn.oidc, enabled: false, createAccounts: false } };
      c.settings.mcp.enabled = false;
      c.settings.title = "Renamed";
    });
    const before = await text();
    const at = await config.readConfigInternal();

    await goBackTo(await copy(then));
    const after = await config.readConfigInternal();
    expect(authOf(await text())).toEqual(authOf(before));
    expect(after.auth).toEqual(at.auth);
    expect(after.auth.users.map((u) => u.id)).not.toContain(member.id);
    expect(after.settings.signIn).toEqual(at.settings.signIn);
    expect(after.settings.mcp.enabled).toBe(false);
    expect(after.settings.media.who).toBe(at.settings.media.who);
    expect(after.settings.title).toBe(now.settings.title);
    // Nor can the ones who were taken off get in by an audience that names them.
    expect(JSON.stringify([after.boards, after.apps, after.bookmarks].flat().map((x) => x.audience))).not.toContain(`"${member.id}"`);
  });

  it("brings back no address or token that lets something in", async () => {
    const then = await text();
    const was = await config.readConfigInternal();
    const push = was.apps.find((a) => a.checkType === "push")!;
    const hooked = was.integrations.filter((i) => i.webhook?.enabled);
    expect(push.pushToken && hooked.length).toBeTruthy();
    await edit((c) => {
      // Made again, one of each; another of each deleted.
      const p = c.apps.find((a) => a.id === push.id)!;
      p.pushToken = "made-again-0123456789abc";
      p.name = "Renamed";
      c.apps.push({ ...p, id: "gone-later", name: "Nightly job", pushToken: "old-token-0123456789abcd" });
      for (const i of c.integrations) if (i.webhook) i.webhook = { ...i.webhook, token: `again-${i.id}`, url: "http://elsewhere" };
      c.settings.webhooks.enabled = false;
    });
    // One in a copy that was deleted after it.
    const withJob = await text();
    await edit((c) => {
      c.apps = c.apps.filter((a) => a.id !== "gone-later");
      c.integrations = c.integrations.filter((i) => i.id !== hooked[0].id);
    });

    await goBackTo(await copy(then));
    let after = await config.readConfigInternal();
    expect(after.apps.find((a) => a.id === push.id)).toMatchObject({ name: push.name, pushToken: "made-again-0123456789abc" });
    const back = after.integrations.find((i) => i.id === hooked[0].id)!;
    expect(back).toMatchObject({ apiKey: hooked[0].apiKey, webhook: { enabled: false, token: "" } });
    expect(after.settings.webhooks.enabled).toBe(false);
    for (const i of after.integrations.filter((i) => i.webhook && i.id !== back.id)) expect(i.webhook!.token).toBe(`again-${i.id}`);

    const { changes } = await goBackTo(await copy(withJob));
    after = await config.readConfigInternal();
    const job = after.apps.find((a) => a.id === "gone-later")!;
    expect(job.pushToken).toMatch(/^[\w-]{24}$/);
    expect(changes.notes).toContain("Nightly job: the push check gets a new address. Put it in the job that reports to it.");
    expect(await text()).not.toContain("old-token");
  });

  it("turns no actions on: they stay on where they were, or go off, as where the service changes", async () => {
    const five = (await config.readConfigInternal()).integrations.slice(0, 5).map((i) => i.id);
    const set = (c: Config, n: number, to: object) => Object.assign(c.integrations.find((i) => i.id === five[n])!, { name: `S${n}` }, to);
    await edit((c) => five.forEach((_, n) => set(c, n, { allowActions: n !== 1, url: `http://s${n}` })));
    const then = await text();
    await edit((c) => {
      set(c, 0, { allowActions: false }); // Turned off since.
      set(c, 1, { allowActions: true }); // Turned on since.
      set(c, 3, { url: "http://moved" }); // Reached elsewhere.
      c.integrations = c.integrations.filter((i) => i.id !== five[4]); // Deleted.
    });
    const { changes } = await goBackTo(await copy(then));
    const after = await config.readConfigInternal();
    expect(five.map((id) => after.integrations.find((i) => i.id === id)!.allowActions)).toEqual([false, false, true, false, false]);
    expect(changes.notes.find((n) => n.includes("actions"))).toBe("S1, S3 and S4: dashboard actions come back turned off. Turn them on again under Integrations.");
  });

  it("says what more people would see, before it's done", async () => {
    await edit((c) => {
      Object.assign(c.apps[0], { name: "Photos", private: false, audience: undefined });
      Object.assign(c.bookmarks[0], { name: "Bank", private: true, audience: { members: true } });
      Object.assign(c.boards[0], { name: "Home", visibility: "public", audience: undefined });
      Object.assign(c.apps[1], { name: "Backups", private: true, audience: { users: ["admin"] } });
    });
    const then = await text();
    await edit((c) => {
      Object.assign(c.apps[0], { private: true, audience: { members: true } });
      Object.assign(c.bookmarks[0], { private: true, audience: undefined });
      Object.assign(c.boards[0], { visibility: "private" });
      Object.assign(c.apps[1], { private: true, audience: undefined });
    });
    const since = await text();
    const { changes } = await goBackTo(await copy(then));
    expect(changes.wider).toEqual([
      { what: "Boards", for: "everyone", names: ["Home"] },
      { what: "Apps", for: "everyone", names: ["Photos"] },
      { what: "Bookmarks", for: "all members", names: ["Bank"] },
    ]);
    // The other way nobody sees more.
    expect((await config.previewCopy(await copy(since))).changes.wider).toEqual([]);
  });

  it("says when search engines would be let list the site again", async () => {
    await edit((c) => void (c.settings.hideFromSearchEngines = false));
    const name = await copy(await text());
    expect((await config.previewCopy(name)).changes.notes).toEqual([]);
    await edit((c) => void (c.settings.hideFromSearchEngines = true));
    expect((await config.previewCopy(name)).changes.notes).toEqual(["Search engines are asked not to list the site now, and wouldn't be any more."]);
  });

  it("says whose passwords and keys come back, by name, and never a value", async () => {
    const was = await config.readConfigInternal();
    const [first] = was.integrations.filter((i) => i.apiKey);
    await edit((c) => {
      c.integrations.find((i) => i.id === first.id)!.apiKey = "the-old-key";
      c.integrations.find((i) => i.id === first.id)!.name = "Mine";
    });
    const then = await text();
    await edit((c) => void (c.integrations.find((i) => i.id === first.id)!.apiKey = "the-new-key"));
    const { changes } = await goBackTo(await copy(then));
    expect(changes.credentials).toEqual(["Mine"]);
    expect(changes.changed).toEqual([{ what: "Integrations", names: ["Mine"] }]);
    expect((await config.readConfigInternal()).integrations.find((i) => i.id === first.id)!.apiKey).toBe("the-old-key");
    expect(JSON.stringify(changes)).not.toMatch(/old-key|new-key|enc:v1/);
  });

  it("uses today's passwords and keys where the copy's were under a key that isn't here", async () => {
    const was = await config.readConfigInternal();
    const [kept, gone] = was.integrations.filter((i) => i.apiKey);
    const { encryptValue } = await import("../config-crypto");
    const { randomBytes } = await import("node:crypto");
    const raw = YAML.load(await text()) as { integrations: { id: string; apiKey?: string }[] };
    const other = randomBytes(32);
    for (const i of raw.integrations) if (i.apiKey) i.apiKey = encryptValue(`old-${i.id}`, other);
    await edit((c) => void (c.integrations = c.integrations.filter((i) => i.id !== gone.id)));
    const { changes } = await goBackTo(await copy(YAML.dump(raw)));
    const after = await config.readConfigInternal();
    expect(after.integrations.find((i) => i.id === kept.id)!.apiKey).toBe(kept.apiKey);
    expect(changes.notes.join(" ")).toMatch(/: the stored passwords and keys were encrypted with a key that isn't here\. Enter them again\./);
  });

  it("sends today's nowhere else: only where the address it goes with is the same", async () => {
    const { encryptValue } = await import("../config-crypto");
    const { randomBytes } = await import("node:crypto");
    const other = randomBytes(32);
    const shut = (v: string) => encryptValue(v, other);
    await edit((c) => {
      const [i] = c.integrations;
      c.integrations = ["same", "moved", "other"].map((id) => ({ ...i, id, type: "sonarr", name: id, url: `http://${id}`, apiKey: `now-${id}`, webhook: undefined }));
      c.settings.alerts.channels = ["mail", "posted"].map((id) => ({ ...c.settings.alerts.channels[0], id, name: id, type: "email", url: "", token: "", userKey: "", smtp: { ...c.settings.alerts.channels[0].smtp, host: `${id}.example.com`, port: 587, pass: `now-${id}` } }));
      c.settings.webhooks.buttons = [];
      c.widgets = [{ ...c.widgets.find((w) => w.type === "api")!, type: "api", id: "figures", title: "Figures", url: "https://a.example.com", headers: [{ name: "X-Key", value: "now-header" }] } as never];
    });
    const then = YAML.load(await text()) as { integrations: Record<string, unknown>[]; widgets: Record<string, unknown>[]; settings: { alerts: { channels: { id: string; smtp: Record<string, unknown> }[] } } };
    for (const i of then.integrations) i.apiKey = shut(`then-${String(i.id)}`);
    then.integrations[1].url = "http://old-address";
    then.integrations[2].type = "radarr";
    for (const c of then.settings.alerts.channels) c.smtp.pass = shut("then");
    then.settings.alerts.channels[1].smtp.host = "old.example.com";
    then.widgets[0] = { ...then.widgets[0], url: "https://b.example.com", headers: [{ name: "X-Key", value: shut("then") }] };
    const { changes } = await goBackTo(await copy(YAML.dump(then)));
    const after = await config.readConfigInternal();
    expect(after.integrations.map((i) => i.apiKey.replace(/^enc:.*/, "shut"))).toEqual(["now-same", "shut", "shut"]);
    expect(after.settings.alerts.channels.map((c) => c.smtp.pass.replace(/^enc:.*/, "shut"))).toEqual(["now-mail", "shut"]);
    expect(await text()).not.toContain("now-header");
    expect(changes.notes.find((n) => n.includes("Enter them again"))).toMatch(/^moved, other, Figures and posted: /);
    expect(changes.credentials).toEqual([]);
  });

  it("says when a safeguard would be off again", async () => {
    const button = { id: "reboot", name: "Reboot", method: "POST" as const, url: "http://box/reboot", body: "" };
    const set = (confirm: boolean, allowInsecureTls: boolean) => (c: Config) => {
      c.settings.webhooks.buttons = [{ ...button, confirm }];
      Object.assign(c.integrations[0], { name: "NAS", allowInsecureTls });
    };
    await edit(set(false, true));
    const loose = await copy(await text());
    await edit(set(true, false));
    const strict = await copy(await text());
    const { changes } = await config.previewCopy(loose);
    expect(changes.changed).toEqual([{ what: "Integrations", names: ["NAS"] }, { what: "Outbound buttons", names: ["Reboot"] }]);
    expect(changes.notes).toEqual(["Reboot: this button runs without asking first, as then.", "NAS: its certificate isn't checked, as then."]);
    await edit(set(false, true));
    expect((await config.previewCopy(strict)).changes.notes).toEqual([]);
  });

  it("names what was renamed since by both names, and each setting by its own", async () => {
    await edit((c) => void Object.assign(c.apps[0], { name: "Sonarr UHD" }));
    const name = await copy(await text());
    await edit((c) => {
      c.apps[0].name = "Sonarr 4K";
      c.settings.weekStart = c.settings.weekStart === "sunday" ? "monday" : "sunday";
      c.settings.siteUrl = "https://new.example.com";
    });
    expect((await config.previewCopy(name)).changes.changed).toEqual([
      { what: "Apps", names: ["Sonarr UHD, now Sonarr 4K"] },
      { what: "Settings", names: ["Weeks start on", "Site address"] },
    ]);
  });

  it("says a to-do list that went with its card comes back empty", async () => {
    const { changeTodoList } = await import("../todo-lists");
    await edit((c) => void c.widgets.push({ id: "errands", type: "todo", title: "Errands" } as never));
    await changeTodoList("errands", { do: "add", id: "milk", text: "Milk" });
    const name = await copy(await text());
    // Taken off by a hand that left its items, then with the card.
    await edit((c) => void (c.widgets = c.widgets.filter((w) => w.id !== "errands")));
    expect((await config.previewCopy(name)).changes.notes).toEqual([]);
    const { removeTodoLists } = await import("../todo-lists");
    await removeTodoLists(["errands"]);
    expect((await config.previewCopy(name)).changes.notes).toEqual(["Errands: this to-do list comes back empty. What was on it went with the card."]);
  });

  it("keeps what a newer version wrote, in the copy and in the accounts here", async () => {
    const raw = YAML.load(await text()) as Record<string, unknown> & { apps: Record<string, unknown>[]; auth: Record<string, unknown> };
    const now = { ...raw, auth: { ...raw.auth, laterHere: 1 } };
    const then = { ...raw, later: { a: 1 }, apps: raw.apps.map((a, i) => (i === 0 ? { ...a, laterToo: true, name: "Then" } : a)), auth: { ...raw.auth, laterThere: 2 } };
    await fs.writeFile(home.at("config.yaml"), YAML.dump(now));
    await goBackTo(await copy(YAML.dump(then)));
    const after = YAML.load(await text()) as typeof raw;
    expect(after.later).toEqual({ a: 1 });
    expect(after.apps[0]).toMatchObject({ laterToo: true, name: "Then" });
    expect(after.auth).toHaveProperty("laterHere", 1);
    expect(after.auth).not.toHaveProperty("laterThere");
  });

  // Played as someone living with it would: a newer version's settings in the
  // file, back past them, then a look at the version that still has them.
  it("says when the settings of a newer version go, or come back, and what this one can't read", async () => {
    const plain = await copy(await text());
    const raw = YAML.load(await text()) as Record<string, unknown> & { apps: Record<string, unknown>[]; widgets: unknown[]; settings: Record<string, unknown> };
    const [app] = raw.apps;
    const newer = `# from later\n${YAML.dump({ ...raw, later: { a: "secret-later" }, settings: { ...raw.settings, tittle: "x" }, apps: [{ ...app, sooner: 1 }, ...raw.apps.slice(1)], widgets: [...raw.widgets, { id: "fish", type: "tank" }] })}`;
    await fs.writeFile(home.at("config.yaml"), newer);
    const kept = await copy(newer);
    expect((await config.previewCopy(kept)).changes).toMatchObject({ same: true });

    const back = await goBackTo(plain);
    const unknown = (app0: string) => ({ what: "Settings this version doesn't know", names: ["later", "settings.tittle", app0] });
    const unread = { what: "Entries this version can't read", names: ['card "fish"'] };
    const key = `app "${String(app.id)}".sooner`;
    expect(back.changes).toMatchObject({ same: false, back: [], changed: [], dropsUnknown: true, notes: ["Comments in config.yaml go back to how they were."] });
    expect(back.changes.gone).toEqual([expect.objectContaining({ what: unknown(key).what, names: expect.arrayContaining(unknown(key).names) }), unread]);
    expect(await text()).not.toMatch(/later|tittle|fish/);

    const { changes } = await config.previewCopy(kept);
    expect(changes).toMatchObject({ same: false, gone: [], changed: [], dropsUnknown: false });
    expect(changes.back).toEqual([expect.objectContaining({ names: expect.arrayContaining(unknown(key).names) }), unread]);
    expect(JSON.stringify(changes)).not.toContain("secret-later");
    await goBackTo(kept);
    expect(YAML.load(await text())).toMatchObject({ later: { a: "secret-later" }, settings: { tittle: "x" } });
    expect(await text()).toContain("# from later");

    // One that's there both times, and holds something else.
    await fs.writeFile(home.at("config.yaml"), newer.replace("secret-later", "another"));
    expect((await config.previewCopy(kept)).changes).toMatchObject({ same: false, back: [], gone: [], changed: [{ what: unknown(key).what, names: ["later"] }] });
    // With its row, it's the row that comes back.
    await edit((c) => void (c.apps = c.apps.slice(1)));
    const { back: rows, changed } = (await config.previewCopy(kept)).changes;
    expect([rows, changed]).toEqual([[{ what: "Apps", names: [app.name] }], [{ what: unknown(key).what, names: ["later"] }]]);
  });

  it("says it's the same only when it is: not where the comments differ, or how it's written", async () => {
    const now = await text();
    const same = await copy(now);
    expect((await config.previewCopy(same)).changes).toMatchObject({ same: true, notes: [] });
    // Spacing alone is nothing to go back for.
    expect((await config.previewCopy(await copy(now.replace(/^settings:/m, "\n\nsettings:")))).changes.same).toBe(true);
    const only = async (t: string) => (await config.previewCopy(await copy(t))).changes;
    expect(await only(`# mine\n${now}`)).toMatchObject({ same: false, back: [], gone: [], changed: [], notes: ["Comments in config.yaml go back to how they were."] });
    const { schemaVersion, ...rest } = YAML.load(now) as Record<string, unknown>;
    expect((await only(YAML.dump({ ...rest, schemaVersion }))).notes).toEqual(["Only how config.yaml is written changes, such as the order of its settings."]);
  });

  it("lets nothing old in by what this version can't read", async () => {
    type Row = Record<string, unknown>;
    const raw = YAML.load(await text()) as { apps: Row[]; integrations: Row[]; settings: Row & { mcp?: Row; webhooks?: Row; media?: Row } };
    const base = { url: "http://later.lan", apiKey: "k" };
    const later = (id: string, over: Row): Row => ({ id, type: "futurething", ...base, ...over });
    const sonarr = raw.integrations.find((i) => i.type === "sonarr")!;
    const then = structuredClone(raw);
    then.settings.mcp = { enabled: true, laterMcp: "then" };
    then.settings.webhooks = { ...then.settings.webhooks, enabled: true, laterHook: "then", poster: false, sonarr: { enabled: true, token: "old-token-sonarr", laterToo: "then" }, radarr: { enabled: "yess" } };
    then.settings.media = { ...then.settings.media, who: "evryone" };
    Object.assign(then.integrations.find((i) => i.id === sonarr.id)!, { webhook: { enabled: true, token: "old-token-own", laterOwn: "then" } });
    then.integrations.push(later("gone", { allowActions: true, webhook: { enabled: true, token: "old-token-gone" } }), later("still", { allowActions: true, webhook: { enabled: true, token: "old-token-still" } }), later("quiet", { allowActions: true }), later("fine", { allowActions: false }));
    then.apps.push({ id: "job", nmae: "Job", checkType: "push", pushToken: "old-token-job" }, { id: "both", nmae: "Both", checkType: "push", pushToken: "old-token-both" });
    const now = structuredClone(raw);
    now.settings.mcp = { enabled: false, laterMcp: "now" };
    now.settings.webhooks = { ...now.settings.webhooks, enabled: false, laterHook: "now" };
    now.integrations.push(later("still", { allowActions: true, webhook: { enabled: true, token: "new-token-still" } }), later("quiet", { allowActions: false }));
    now.apps.push({ id: "both", nmae: "Both", checkType: "push", pushToken: "new-token-both" });
    await fs.writeFile(home.at("config.yaml"), YAML.dump(now));
    const { changes } = await goBackTo(await copy(YAML.dump(then)));
    const file = await text();
    const after = YAML.load(file) as typeof raw;
    expect(file).not.toMatch(/old-token|yess|evryone/);
    expect(after.settings.mcp).toMatchObject({ enabled: false, laterMcp: "now" });
    expect(after.settings.webhooks).toMatchObject({ enabled: false, laterHook: "now", poster: false });
    expect(JSON.stringify(after.settings.webhooks)).not.toContain("then");
    const row = (id: string) => after.integrations.find((i) => i.id === id);
    expect(row(sonarr.id as string)!.webhook ?? {}).not.toHaveProperty("laterOwn");
    expect(row("gone")).toEqual(later("gone", {}));
    expect(row("still")).toEqual(later("still", { allowActions: true, webhook: { enabled: true, token: "new-token-still" } }));
    expect(row("quiet")).toEqual(later("quiet", {}));
    expect(row("fine")).toEqual(later("fine", { allowActions: false }));
    expect(after.apps.find((a) => a.id === "job")).not.toHaveProperty("pushToken");
    expect(after.apps.find((a) => a.id === "both")).toHaveProperty("pushToken", "new-token-both");
    expect(changes.notes).toContain("gone, quiet and job: this version can't read them, so they come back without the old inbound webhook, push address or actions.");
  });

  it("keeps no yes for a service whose address is in a key this version doesn't know", async () => {
    type Row = Record<string, unknown>;
    const raw = YAML.load(await text()) as { integrations: Row[] };
    const later = (host: string, over: Row = {}): Row => ({ id: "later", type: "futurething", host, allowActions: true, ...over });
    const go = async (then: Row, now: Row) => {
      await fs.writeFile(home.at("config.yaml"), YAML.dump({ ...raw, integrations: [...raw.integrations, now] }));
      const { changes } = await goBackTo(await copy(YAML.dump({ ...raw, integrations: [...raw.integrations, then] })));
      const row = (YAML.load(await text()) as typeof raw).integrations.find((i) => i.id === "later");
      return { row, notes: changes.notes.filter((n) => n.startsWith("later: ")) };
    };
    const elsewhere = await go(later("old.lan"), later("new.lan"));
    expect(elsewhere.row).toEqual({ id: "later", type: "futurething", host: "old.lan" });
    expect(elsewhere.notes).toHaveLength(1);
    // All as it is now but for the webhook, which is now's.
    const same = await go(later("new.lan", { webhook: { enabled: true, token: "old-token" } }), later("new.lan", { webhook: { enabled: true, token: "new-token" } }));
    expect(same).toEqual({ row: later("new.lan", { webhook: { enabled: true, token: "new-token" } }), notes: [] });
  });

  it("brings nothing back that isn't a list, a section or an entry where one belongs", async () => {
    type Row = Record<string, unknown>;
    const raw = YAML.load(await text()) as { integrations: Row[]; settings: Row };
    const old = { webhook: { enabled: true, token: "old-token" }, pushToken: "old-token" };
    const go = async (then: Row) => {
      const { changes } = await goBackTo(await copy(YAML.dump(then)));
      expect(await text()).not.toContain("old-token");
      return changes.notes.filter((n) => n.includes("doesn't come back"));
    };
    expect(await go({ ...raw, integrations: { one: old }, apps: { two: old } })).toEqual(["integrations and apps: this version can't read what the earlier one has there, so that doesn't come back."]);
    expect(await go({ ...raw, integrations: [...raw.integrations, [old]] })).toEqual(["an entry in integrations: this version can't read what the earlier one has there, so that doesn't come back."]);
    expect(await go({ ...raw, settings: { ...raw.settings, webhooks: [old] } })).toEqual(["settings.webhooks: this version can't read what the earlier one has there, so that doesn't come back."]);
    // Left blank, there's nothing to say.
    expect(await go({ ...raw, settings: { ...raw.settings, webhooks: null } })).toEqual([]);
  });

  it("does nothing when what it changes isn't what was said", async () => {
    const name = await copy(await text());
    const { seen } = await config.previewCopy(name);
    await edit((c) => void (c.settings.title = "Renamed meanwhile"));
    const before = await text();
    await expect(config.restoreCopy(name, seen)).rejects.toThrow("changed meanwhile");
    expect(await text()).toBe(before);
    // A sign-in in between is no such change.
    const again = await config.previewCopy(name);
    await config.noteSignIn("admin");
    await config.restoreCopy(name, again.seen);
    expect((await config.readConfigInternal()).settings.title).not.toBe("Renamed meanwhile");
  });

  it("says what isn't a copy it can go back to, and leaves everything as it is", async () => {
    const before = await text();
    const broken = await copy("settings: [\n");
    const empty = await copy("# nothing\n");
    const list = await copy("- a\n- b\n");
    const newer = await copy("schemaVersion: 99\n");
    const fine = await copy(before);
    const states = new Map((await config.listConfigCopies()).map((c) => [c.name, c.state]));
    expect([broken, empty, list, newer, fine].map((n) => states.get(n))).toEqual(["unreadable", "unreadable", "unreadable", "newer", "ok"]);
    for (const n of [broken, empty, list]) await expect(config.previewCopy(n)).rejects.toThrow(config.UnreadableCopyError);
    await expect(config.previewCopy(newer)).rejects.toThrow("newer CtrlCenter");
    for (const n of ["2026-01-01T00-00-00-000Z.before-save.yaml", "../config.yaml", "config.yaml"]) await expect(config.previewCopy(n)).rejects.toThrow(config.NotFoundError);
    expect(await text()).toBe(before);
  });

  it("goes back to one written by hand with anchors, without its comments", async () => {
    const auth = authOf(await text());
    const then = `schemaVersion: 3
base: &b { title: Anchored }
settings: { <<: *b }
apps:
  - { id: one, name: One, url: "https://one.example.com" }
`;
    await goBackTo(await copy(then));
    const after = await config.readConfigInternal();
    expect(after.settings.title).toBe("Anchored");
    expect(after.apps.map((a) => a.name)).toEqual(["One"]);
    expect(authOf(await text())).toEqual(auth);
    expect(warn).not.toHaveBeenCalled();
  });

  it("still says when what was here couldn't be kept", async () => {
    const name = await copy(await text());
    await edit((c) => void (c.settings.title = "Renamed"));
    const { seen } = await config.previewCopy(name);
    const fsp = (await import("fs/promises")).default;
    const real = fsp.open.bind(fsp);
    vi.spyOn(fsp, "open").mockImplementation(((file: string, ...rest: unknown[]) => {
      if (String(file).includes("before-restore")) throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
      return (real as (...a: unknown[]) => unknown)(file, ...rest);
    }) as typeof fsp.open);
    expect((await config.restoreCopy(name, seen)).kept).toBeNull();
    expect((await config.readConfigInternal()).settings.title).not.toBe("Renamed");
  });
});

// Each release's own file, as the copy kept before the upgrade to this one.
describe.each(RELEASES)("going back to a copy %s wrote", (release) => {
  it("reads as that file did, with today's accounts and permissions", async () => {
    await open(release);
    const then = await text();
    const was = await config.readConfigInternal();
    await config.updatePermissions({ everyone: { take: ["counts"] }, members: { take: ["health"] } } as never);
    await config.setAccountPassword("admin", "new-hash", "new-salt");
    await edit((c) => {
      c.apps = [];
      c.widgets = [];
      c.boards = c.boards.slice(0, 1);
      c.settings.title = "Emptied";
    });
    const at = await config.readConfigInternal();
    const { changes } = await goBackTo(await copy(then));
    const after = await config.readConfigInternal();
    expect(after.auth).toEqual(at.auth);
    const plain = (c: Config) => JSON.parse(JSON.stringify({ ...c, auth: null, apps: c.apps.map((a) => ({ ...a, pushToken: "" })), integrations: c.integrations.map((i) => ({ ...i, allowActions: null })), settings: { ...c.settings, media: { ...c.settings.media, who: null } } }));
    expect(plain(after)).toEqual(plain(was));
    expect(changes.back.find((b) => b.what === "Apps")!.names).toHaveLength(was.apps.length);
    expect((await config.unreadConfigEntries()).filter((e) => !/readarr/.test(e.what))).toEqual([]);
  });
});
