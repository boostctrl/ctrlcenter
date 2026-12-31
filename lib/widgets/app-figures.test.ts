import { afterEach, describe, expect, it, vi } from "vitest";

// The figures on an app's card (#1231). What a board carries of a service for
// each viewer: the figures its tile would show them, in words, and nothing
// at all, not even that there is one, of what it wouldn't.
const { getMonitorSnapshot } = vi.hoisted(() => ({ getMonitorSnapshot: vi.fn() }));
vi.mock("../monitor", () => ({ getMonitorSnapshot }));

import { figuresOf } from "@/components/monitor/figures";
import { integrationSchema, MAX_FIGURES, RESPONSE_FIGURE, type Integration } from "../schema";
import { SERVICE_IDS } from "../services/ids";
import type { MonitorEntry } from "../monitor";
import { accessOf, type Permission } from "../permissions";
import { asWho } from "../testing/access";
import { L, NOW, SNAPSHOTS } from "../testing/leak-snapshots";
import { loadAppFigures, type AppFiguresRead } from "./app-figures";

type App = Parameters<typeof loadAppFigures>[0][number];
const of = (type: Integration["type"], over: object = {}) => integrationSchema.parse({ id: type, type, url: "http://s", apiKey: "k", ...over });
const app = (over: Partial<App> = {}): App => ({ id: "a", monitor: true, checkType: "http", integration: "sonarr", ...over });
const entry = (i: Integration, over: object = {}) =>
  ({ id: i.id, type: i.type, label: "x", configured: true, enabled: true, urlSet: true, actionsAllowed: false, data: SNAPSHOTS[i.type], error: null, at: NOW, ...over }) as MonitorEntry;
const answer = (over: object = {}) => getMonitorSnapshot.mockImplementation(async (list: Integration[]) => list.map((i) => entry(i, over)));

const load = (apps: App[], integrations: Integration[], who: "admin" | "member" | "visitor" | ReturnType<typeof asWho>, over: object = {}) =>
  loadAppFigures(apps, integrations, { access: typeof who === "string" ? asWho(who) : who, now: NOW, checksOn: true, wait: 1000, ...over });
const sonarr = of("sonarr");
const keys = (read: AppFiguresRead | undefined) => read?.figures.map((f) => f.key);

afterEach(() => vi.clearAllMocks());

describe("who gets an app's figures", () => {
  it("is admins alone until it's set, and nobody else learns there are any", async () => {
    answer();
    expect(keys((await load([app()], [sonarr], "admin")).a)).toEqual(["imported", "upcoming", "grabbed"]);
    getMonitorSnapshot.mockClear();
    for (const who of ["member", "visitor"] as const) expect(await load([app()], [sonarr], who)).toEqual({});
    // Nor is the service asked on their account.
    expect(getMonitorSnapshot).not.toHaveBeenCalled();
  });

  it("follows a tile's Who sees it: members, then everyone", async () => {
    answer();
    const seen = async (figuresFor: App["figuresFor"]) => {
      const out: string[] = [];
      for (const who of ["admin", "member", "visitor"] as const) if ((await load([app({ figuresFor })], [sonarr], who)).a) out.push(who);
      return out;
    };
    expect(await seen("admin")).toEqual(["admin"]);
    expect(await seen("members")).toEqual(["admin", "member"]);
    expect(await seen("public")).toEqual(["admin", "member", "visitor"]);
    // And takes Counts and states, as a tile does (#1183).
    const without: Permission[] = ["readingPage"];
    const none = accessOf({ auth: { permissions: { everyone: without, members: without } }, settings: { media: { who: "members" } } }, null);
    expect(await load([app({ figuresFor: "public" })], [sonarr], none)).toEqual({});
  });

  it.each(SERVICE_IDS)("%s: sends a visitor and a member no name, address or message, whatever is picked", async (type) => {
    answer();
    const all = figuresOf(type).map((f) => f.key);
    for (let at = 0; at < all.length; at += MAX_FIGURES) {
      const apps = [app({ integration: type, figures: all.slice(at, at + MAX_FIGURES), figuresFor: "public" })];
      const list = [of(type)];
      const [visitor, member, admin] = [await load(apps, list, "visitor"), await load(apps, list, "member"), await load(apps, list, "admin")];
      expect(JSON.stringify([visitor, member])).not.toContain("LEAK");
      // They nest: each has at least what the one before it does.
      const [v, m, a] = [visitor, member, admin].map((x) => keys(x.a) ?? []);
      expect(m).toEqual(expect.arrayContaining(v));
      expect(a).toEqual(expect.arrayContaining(m));
    }
  });

  it("leaves out a figure they may not see without a sign of it", async () => {
    answer();
    const apps = [app({ integration: "proxmox", figures: ["cpu", "guests", "memory"], figuresFor: "public" }), app({ id: "b", integration: "proxmox", figures: ["cpu"], figuresFor: "public" })];
    for (const who of ["visitor", "member"] as const) {
      const out = await load(apps, [of("proxmox")], who);
      expect(out.a.figures).toEqual([{ key: "guests", label: "guests up", value: "3" }]);
      // Only admins' figures: they'd get a card whose dot spoke for a service
      // nothing on it names, so there's no entry.
      expect(out.b).toBeUndefined();
    }
  });

  it("has the app's own response time for anyone signed in, and never a visitor (#1191)", async () => {
    answer();
    const apps = [app({ figures: ["grabbed", RESPONSE_FIGURE], figuresFor: "public" }), app({ id: "alone", integration: undefined, figures: [RESPONSE_FIGURE], figuresFor: "public" })];
    const member = await load(apps, [sonarr], "member");
    // The card fills it in from the checks: no value is sent.
    expect(member.a.figures).toEqual([{ key: "grabbed", label: "grabbed", value: "1" }, { key: RESPONSE_FIGURE, label: "response", value: null }]);
    expect(keys(member.alone)).toEqual([RESPONSE_FIGURE]);
    const visitor = await load(apps, [sonarr], "visitor");
    expect(keys(visitor.a)).toEqual(["grabbed"]);
    expect(visitor.alone).toBeUndefined();
    // Nor where nothing times it.
    expect(keys((await load(apps, [sonarr], "admin", { checksOn: false })).a)).toEqual(["grabbed"]);
    for (const over of [{ monitor: false }, { checkType: "push" as const }]) expect((await load([{ ...apps[1], ...over }], [sonarr], "admin")).alone).toBeUndefined();
  });
});

describe("the card's own mark", () => {
  const amber = { data: { upcoming: [], recent: [], health: [{ type: "warning", message: L("Indexers unavailable due to failures: Nyaa") }] } };
  const mark = async (who: "admin" | "member" | "visitor") => (await load([app({ figuresFor: "public" })], [sonarr], who)).a.mark;

  it("is the integration's red for whoever its tile is red for, saying which it is, and what only to an admin", async () => {
    answer();
    expect(await mark("admin")).toEqual({ word: "Needs fixing", title: `Sonarr: ${L("health")}`, why: "1 error" });
    // With why in a few words, as far as their tile says it (#1486).
    expect(await mark("member")).toEqual({ word: "Needs an admin", title: "Sonarr: 1 error", why: "1 error" });
    // Whose it is, as it isn't theirs (#1535).
    expect(await mark("visitor")).toEqual({ word: "Needs an admin", title: "Sonarr: it needs an admin", why: "Needs an admin" });
  });

  it("stays for an admin where none of its figures has anything to show", async () => {
    answer();
    const apps = [app({ figures: [RESPONSE_FIGURE], figuresFor: "public", monitor: false })];
    expect((await load(apps, [sonarr], "admin")).a).toEqual({ figures: [], mark: { word: "Needs fixing", title: `Sonarr: ${L("health")}`, why: "1 error" }, details: "/admin/integrations/sonarr" });
    for (const who of ["member", "visitor"] as const) expect((await load(apps, [sonarr], who)).a).toBeUndefined();
  });

  it("is its amber for those with Health alone", async () => {
    answer(amber);
    expect(await mark("admin")).toMatchObject({ word: "Worth a look", title: expect.stringContaining("LEAK") });
    expect(await mark("member")).toEqual({ word: "Worth a look", title: "Sonarr: 1 warning", why: "1 warning" });
    expect(await mark("visitor")).toBeUndefined();
  });

  // #1475: an admin's card named one of Radarr's three and said nothing of the
  // others, nor that downloads are stuck unless that's one of its figures.
  it("counts all of it for an admin too, and names the worst with how many more there are", async () => {
    const stuck = [{ key: "a", name: "A film", failed: true }];
    answer({
      data: { upcoming: [], recent: [], health: [{ type: "warning", message: "Missing root folder: /films" }, { type: "error", message: "All download clients are unavailable." }], downloads: { total: 1, stuck } },
    });
    const { a } = await load([app({ figures: ["upcoming"] })], [sonarr], "admin");
    expect(a.mark).toEqual({ word: "Needs fixing", title: "Sonarr: All download clients are unavailable, and 2 more problems", why: "1 error · 1 download stuck" });
    answer({ data: { upcoming: [], recent: [], health: [], downloads: { total: 1, stuck } } });
    expect((await load([app({ figures: ["upcoming"] })], [sonarr], "admin")).a.mark).toEqual({ word: "Worth a look", title: "Sonarr: A download is stuck: A film", why: "1 download stuck" });
    // Nothing its own tile counts for anyone: the link says where to read it.
    answer({ data: { ...(SNAPSHOTS.truenas as object), alerts: [], pools: [{ name: "tank", status: "ONLINE", healthy: true, usedRatio: 0.93, free: 1e12 }] } });
    expect((await load([app({ integration: "truenas" })], [of("truenas")], "admin")).a.mark).toEqual({ word: "Needs fixing", title: "TrueNAS: Pool tank is 93% full" });
  });

  // #1486: "1 warning" beside a dot that was for "1 error · 1 download stuck",
  // and an old "1 stuck" with no word that it's old.
  it("counts as said in the row only where its figures are all of it", async () => {
    const said = async (figures: string[], data: object, over: object = {}) => {
      answer({ data: { upcoming: [], recent: [], health: [], ...data }, ...over });
      const { mark } = (await load([app({ figures, figuresFor: "members" })], [sonarr], "member")).a;
      return [mark?.why, mark?.said ?? false];
    };
    const health = (...types: string[]) => types.map((type) => ({ type, message: "No indexers available" }));
    const stuck = { downloads: { total: 2, stuck: [{ key: "a", name: "A", failed: true }, { key: "b", name: "B", failed: false }] } };
    const both = { health: health("error", "warning"), ...stuck };
    expect(await said(["warnings"], both)).toEqual(["1 error · 2 downloads stuck", false]);
    expect(await said(["stuck"], both)).toEqual(["1 error · 2 downloads stuck", false]);
    expect(await said(["errors", "stuck"], both)).toEqual(["1 error · 2 downloads stuck", true]);
    expect(await said(["stuck", "upcoming"], stuck)).toEqual(["2 downloads stuck", true]);
    expect(await said(["stuck"], stuck, { error: "Couldn't connect" })).toEqual(["Figures from a while ago", false]);
    // And of another kind, in its own words.
    answer({ data: { ...(SNAPSHOTS.qbittorrent as object), counts: { total: 9, downloading: 0, seeding: 7, paused: 0, errored: 2, stalled: 0 }, errored: [{ hash: "a", name: "A" }, { hash: "b", name: "B" }] } });
    const { mark } = (await load([app({ integration: "qbittorrent", figures: ["seeding", "errored"], figuresFor: "members" })], [of("qbittorrent")], "member")).a;
    expect(mark).toMatchObject({ why: "2 errored torrents", said: true });
  });

  // A pointer reads it off the card; a phone and a keyboard are led to it.
  it("leads an admin to what's wrong, and nobody else", async () => {
    answer();
    const details = async (who: "admin" | "member" | "visitor") => (await load([app({ figuresFor: "public" })], [sonarr], who)).a.details;
    expect(await details("admin")).toBe("/admin/integrations/sonarr");
    for (const who of ["member", "visitor"] as const) expect(await details(who)).toBeUndefined();
    // A lighter one's too (#1442).
    answer({ type: "scrutiny", data: SNAPSHOTS.scrutiny, error: "Timed out" });
    expect((await load([app({ integration: "scrutiny" })], [of("scrutiny")], "admin")).a.details).toBe("/admin/integrations/scrutiny");
    // With nothing to show, to its settings.
    answer({ data: null, error: "Couldn't connect" });
    expect((await load([app({ integration: "emby" })], [of("emby")], "admin")).a.details).toBe("/admin/integrations?edit=emby");
    answer({ data: null, configured: false, enabled: false });
    expect((await load([app({ integration: "emby" })], [of("emby")], "admin")).a.details).toBe("/admin/integrations?edit=emby");
  });

  it("is amber on its last reading, whose figures stay", async () => {
    answer({ error: L("http://10.0.0.5 refused") });
    const out = await load([app({ figuresFor: "public" })], [sonarr], "visitor");
    expect(out.a.figures[2]).toEqual({ key: "grabbed", label: "grabbed", value: "1" });
    // Not "Not up to date", which read as an app to update (#1486).
    expect(out.a.mark).toMatchObject({ word: "Old figures", why: "Figures from a while ago" });
    expect(JSON.stringify(out)).not.toContain("LEAK");
  });
});

describe("an integration that can't say anything", () => {
  const apps = [app({ figures: ["grabbed", RESPONSE_FIGURE], figuresFor: "public" })];
  const response = { key: RESPONSE_FIGURE, label: "response", value: null };

  it("tells the admin why, and that it's the figures", async () => {
    answer({ data: null, error: "Couldn't connect" });
    expect((await load(apps, [sonarr], "admin")).a).toEqual({
      // The app's own time is still the app's (#1486).
      figures: [response],
      note: "Figures missing. Can't reach it",
      mark: { word: "No figures", title: "Sonarr: Can't reach it", why: "Figures can't be read right now" },
      details: "/admin/integrations?edit=sonarr",
    });
    // The app may be fine: it's the integration that isn't.
    answer({ data: null, error: "HTTP 404" });
    expect((await load(apps, [sonarr], "admin")).a.note).toMatch(/^Figures missing\. HTTP 404 — /);
    expect((await load([app({ figures: ["grabbed"] })], [sonarr], "admin")).a.note).toMatch(/^No figures\. HTTP 404 — /);
  });

  it("keeps the row and the amber dot for anyone else, in their tile's words, when it can't be read", async () => {
    answer({ data: null, error: L("http://10.0.0.5 refused") });
    const [member, visitor] = [await load(apps, [sonarr], "member"), await load(apps, [sonarr], "visitor")];
    const grabbed = { key: "grabbed", label: "grabbed", value: null };
    // The app's own time is still the app's.
    expect(member.a.figures).toEqual([grabbed, response]);
    expect(visitor.a.figures).toEqual([grabbed]);
    expect(member.a.mark).toMatchObject({ word: "No figures", title: expect.stringMatching(/^Sonarr: ./), why: "Figures can't be read right now" });
    expect(visitor.a.mark?.title).toBe("Sonarr: Not available right now");
    for (const said of [member, visitor]) {
      expect(JSON.stringify(said)).not.toMatch(/LEAK|10\.0/);
      expect([said.a.note, said.a.details]).toEqual([undefined, undefined]);
    }
  });

  it("says one turned off, or not connected, to the admin alone", async () => {
    answer({ data: null, configured: false, enabled: false });
    expect((await load(apps, [sonarr], "admin")).a).toEqual({ figures: [response], note: "Its integration is off", details: "/admin/integrations?edit=sonarr" });
    expect((await load(apps, [sonarr], "visitor")).a).toEqual({ figures: [] });
    answer({ data: null, configured: false, urlSet: false });
    expect((await load(apps, [sonarr], "admin")).a).toEqual({ figures: [response], note: "Its integration isn't set up yet", details: "/admin/integrations?edit=sonarr" });
  });

  it("is an ordinary card when it's gone, or its read breaks", async () => {
    expect(await load([app()], [], "admin")).toEqual({});
    expect(getMonitorSnapshot).not.toHaveBeenCalled();
    getMonitorSnapshot.mockRejectedValue(new Error("boom"));
    expect((await load([app()], [sonarr], "admin")).a).toEqual({ figures: [] });
  });
});

describe("a slow service", () => {
  it("holds the row's room with its labels, and fills it in when it answers", async () => {
    let go = () => {};
    getMonitorSnapshot.mockImplementation((list: Integration[]) => new Promise((resolve) => (go = () => resolve(list.map((i) => entry(i))))));
    const { a } = await load([app({ figures: ["grabbed", "upcoming"] })], [sonarr], "admin", { wait: 5 });
    expect(a.figures).toEqual([{ key: "grabbed", label: "grabbed", value: null }, { key: "upcoming", label: "upcoming", value: null }]);
    go();
    expect((await a.late)?.figures.map((f) => f.value)).toEqual(["1", "1"]);
  });

  it("is read once for the apps that share it", async () => {
    answer();
    const out = await load([app(), app({ id: "b", figures: ["upcoming"] })], [sonarr, of("plex")], "admin");
    expect(Object.keys(out).sort()).toEqual(["a", "b"]);
    expect(getMonitorSnapshot).toHaveBeenCalledTimes(1);
    expect(getMonitorSnapshot.mock.calls[0][0].map((i: Integration) => i.id)).toEqual(["sonarr"]);
  });
});
