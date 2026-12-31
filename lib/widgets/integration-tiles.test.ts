import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// Board tiles for integrations (#301). The security property: a tile set to
// "Everyone" is built only from counts and states, so nothing identifying in
// a service's snapshot — names, titles, hosts, users, domains, messages —
// ever reaches a public board.
const { getMonitorSnapshot, listedContainers } = vi.hoisted(() => ({ getMonitorSnapshot: vi.fn(), listedContainers: vi.fn() }));
vi.mock("../monitor", () => ({ getMonitorSnapshot, listedContainers }));

import { PUBLIC_GLANCES, GLANCES, tileContent } from "@/components/monitor/glances";
import { integrationTiles, shownToGuests, tileShownTo, viewFor, viewOf } from "./integration-tiles";
import { integrationSchema, newInstance, type InstanceOf } from "../schema";
import { LISTING_IDS, LITE_IDS, PLAYING_IDS, SERVICE_IDS, type LiteServiceId, type ServiceId } from "../services/ids";
import { LITE_CATALOG } from "../services/catalog";
import { mapLiteSnapshot } from "../services/lite";
import { combinedStreams } from "../streams";
import type { MonitorEntry } from "../monitor";
import type { Permission } from "@/lib/permissions";
import { asWho } from "../testing/access";
import { L, NOW, SNAPSHOTS } from "../testing/leak-snapshots";

afterEach(() => vi.clearAllMocks());

describe("public views", () => {
  it.each(SERVICE_IDS)("%s shows counts and states, nothing identifying", (type) => {
    const view = (PUBLIC_GLANCES[type] as (d: unknown, now: number) => unknown)(SNAPSHOTS[type], NOW);
    expect(JSON.stringify(view)).not.toContain("LEAK");
  });

  it("the admin glances do carry the details (so the fixtures exercise the fields)", () => {
    const leaky = SERVICE_IDS.filter((type) =>
      JSON.stringify((GLANCES[type] as (d: unknown, now: number) => unknown)(SNAPSHOTS[type], NOW)).includes("LEAK")
    );
    expect(leaky.length).toBeGreaterThan(4);
  });

  it("an offline tile tells the public nothing about why", () => {
    const entry = {
      id: "s",
      type: "sonarr" as const,
      label: "Sonarr",
      configured: true,
      enabled: true,
      urlSet: true,
      actionsAllowed: false,
      data: null,
      error: L("http://10.0.0.5 refused"),
      at: null,
    };
    expect(JSON.stringify(tileContent(entry, NOW, "public"))).not.toContain("LEAK");
    expect(JSON.stringify(tileContent(entry, NOW, "admin"))).toContain("LEAK");
  });
});

// #1165: a tile for anyone signed in shows what a media server plays and how
// many streams, but not who watches, the server's name or an error.
describe("members' views", () => {
  const entry = (type: ServiceId, data: unknown, error: string | null = null) => ({
    id: type,
    type,
    label: "x",
    configured: true,
    enabled: true,
    urlSet: true,
    actionsAllowed: false,
    data,
    error,
    at: error ? null : NOW,
  }) as MonitorEntry;

  // #1138: a stale card said only "Stale" beside its last figures.
  it("says first why an admin's card shows its last reading", () => {
    const fresh = tileContent(entry("sonarr", SNAPSHOTS.sonarr), NOW, "admin");
    const stale = tileContent(entry("sonarr", SNAPSHOTS.sonarr, "Couldn't connect"), NOW, "admin");
    expect(stale.state).toBe("stale");
    expect(stale.lines).toEqual(["Can’t reach · last reading", ...fresh.lines].slice(0, 3));
    expect(tileContent(entry("sonarr", SNAPSHOTS.sonarr, "HTTP 401"), NOW, "admin").lines[0]).toBe("Key refused · last reading");
    // By what it signs in with (#1419: "Key refused", of Navidrome, which has
    // a username and a password).
    expect(tileContent(entry("navidrome", SNAPSHOTS.navidrome, "Sign-in refused — check the username and password"), NOW, "admin").lines[0]).toBe("Sign-in refused · last reading");
    expect(tileContent(entry("plex", SNAPSHOTS.plex, "HTTP 401"), NOW, "admin").lines[0]).toBe("Token refused · last reading");
    // And how old it is, once mounted (#1136: STALE never said since when).
    const read = { ...entry("sonarr", SNAPSHOTS.sonarr, "Couldn't connect"), readAt: NOW - 12 * 60_000 } as MonitorEntry;
    expect(tileContent(read, NOW, "admin").lines[0]).toBe("Can’t reach · last reading 12m ago");
    expect(tileContent(read, null, "admin").lines[0]).toBe("Can’t reach · last reading");
    // Not for anyone else: no error, nor its kind, reaches them.
    for (const view of ["member", "public"] as const) {
      expect(tileContent(entry("sonarr", SNAPSHOTS.sonarr, "Couldn't connect"), NOW, view).lines[0]).not.toMatch(/last reading/);
    }
  });

  // #1169: "13 THIS WEEK" in red read as 13 errors, for anyone.
  it("leaves an *arr's week count its own colour when it has an error, for anyone", () => {
    for (const view of ["admin", "member", "public"] as const) {
      expect(tileContent(entry("sonarr", SNAPSHOTS.sonarr), NOW, view)).toMatchObject({ alert: true, calm: true });
    }
  });

  it("has a media server of each kind", () => {
    expect([...PLAYING_IDS].sort()).toEqual(["audiobookshelf", "emby", "jellyfin", "navidrome", "plex", "tautulli"]);
  });

  it.each(PLAYING_IDS)("%s shows the titles playing, and no one watching them", (type) => {
    const view = JSON.stringify(tileContent(entry(type, SNAPSHOTS[type]), NOW, "member"));
    expect(view).toContain("LEAK-title");
    expect(view.replaceAll("LEAK-title", "")).not.toContain("LEAK");
  });

  it.each(SERVICE_IDS.filter((t) => !PLAYING_IDS.includes(t) && !["sonarr", "radarr"].includes(t)))("%s shows what the public sees", (type) => {
    expect(tileContent(entry(type, SNAPSHOTS[type]), NOW, "member")).toEqual(tileContent(entry(type, SNAPSHOTS[type]), NOW, "public"));
  });

  // Its try-out: Radarr's tile was red with nothing saying why.
  it.each(["sonarr", "radarr"] as const)("%s shows what the public sees, and how many health problems, never what they are", (type) => {
    const member = tileContent(entry(type, SNAPSHOTS[type]), NOW, "member");
    const pub = tileContent(entry(type, SNAPSHOTS[type]), NOW, "public");
    expect(member).toEqual({ ...pub, lines: [...pub.lines, type === "sonarr" ? "1 error" : "1 warning"], ...(type === "sonarr" ? { wrong: "1 error" } : {}) });
    expect(JSON.stringify(member)).not.toContain("LEAK");
  });

  it("counts the streams, and says how many more than the titles it shows, and how they play", () => {
    const sessions = ["A", "B", "C"].map((title) => ({ title, user: L("user"), playback: "direct", paused: false, progress: 1, player: "p", remote: false }));
    const view = tileContent(entry("plex", { ...(SNAPSHOTS.plex as object), streamCount: 3, transcodeCount: 0, sessions }), NOW, "member");
    expect(view).toMatchObject({ center: "3", caption: "streams", lines: ["A", "B", "and 1 more", "Direct play"] });
    // Its try-out: the public tile's "1 transcode" was missing, leaving the ring's arc unexplained.
    const one = tileContent(entry("plex", { ...(SNAPSHOTS.plex as object), streamCount: 1, transcodeCount: 1, sessions: sessions.slice(0, 1) }), NOW, "member");
    expect(one).toMatchObject({ lines: ["A"], arc: "Transcoding" });
    expect(tileContent(entry("plex", { ...(SNAPSHOTS.plex as object), streamCount: 0, transcodeCount: 0, sessions: [] }), NOW, "member").lines).toEqual([
      "Nothing playing",
    ]);
  });

  // #1482: one title, cut, and nothing of the other two.
  it("says as much of what a lighter server plays to an admin as to a member", () => {
    const fields = [
      { label: "Streams", value: "3", number: 3 },
      { label: "Transcoding", of: "Streams", value: "1", number: 1 },
      { label: "Movies", value: "40", number: 40 },
    ];
    const lines = (view: Parameters<typeof tileContent>[2]) =>
      tileContent(entry("emby", { fields, share: null, trouble: [], playing: ["A", "B", "C"].map((title) => ({ title })) }), NOW, view).lines;
    expect(lines("member")).toEqual(["A", "B", "and 1 more"]);
    expect(lines("admin")).toEqual(["A", "B", "and 1 more", "1 of 3 transcoding · Movies 40"]);
  });

  // #1482: one whose play method Emby didn't send was counted as direct.
  it("doesn't say a stream is direct when Emby didn't say how it plays", () => {
    const data = mapLiteSnapshot(LITE_CATALOG.emby, {
      info: { Version: "4.9.0.0" },
      sessions: [
        { NowPlayingItem: { Name: "A" }, PlayState: { PlayMethod: "DirectStream" } },
        { NowPlayingItem: { Name: "B" }, PlayState: { IsPaused: false } },
        { PlayState: {} },
      ],
      counts: { MovieCount: 40, SeriesCount: 2 },
    });
    expect(data.unsaid).toBe(1);
    const lines = (view: Parameters<typeof tileContent>[2]) => tileContent(entry("emby", data), NOW, view).lines;
    expect(lines("member")).toEqual(["A", "B"]);
    expect(lines("admin")).toEqual(["A", "B", "Movies 40 · Shows 2"]);
    expect(combinedStreams([entry("emby", data)])).toMatchObject({ total: 2, transcoding: 0, unsaid: 1 });
  });

  // #1177: Emby and Audiobookshelf showed members only their counts. Read
  // from the real ones' answers, where who's playing, on what and from where
  // sits beside each title.
  it("says what a real Emby and Audiobookshelf play, never who or where", () => {
    const read = (type: "emby" | "audiobookshelf") => {
      const { replies } = JSON.parse(readFileSync(path.join(process.cwd(), `lib/services/catalog/checked/${type}.json`), "utf8"));
      const data = mapLiteSnapshot(LITE_CATALOG[type], replies);
      expect(Object.keys(data.playing![0])).toEqual(type === "emby" ? ["title", "method"] : ["title"]);
      return (view: Parameters<typeof tileContent>[2]) => tileContent(entry(type, data), NOW, view);
    };
    const emby = read("emby");
    expect(emby("member")).toMatchObject({ center: "2", caption: "streams", ring: 0, lines: ["Example Show · S01E01 · Example Show - S01E01", "Night of the Living Dead (1968)", "Direct play"] });
    expect(emby("playing").lines).toEqual(emby("member").lines);
    const books = read("audiobookshelf");
    expect(books("member")).toMatchObject({ center: "1", caption: "listening", lines: ["The Time Machine · H. G. Wells", "Libraries 1", "Online 0"] });
    // An admin's says no less, and a set without What's playing nothing.
    expect(books("admin").lines).toEqual(["The Time Machine · H. G. Wells", "Libraries 1", "Online 0"]);
    expect(emby("admin").lines).toEqual(["Example Show · S01E01 · Example Show - S01E01", "Night of the Living Dead (1968)", "None transcoding · Movies 2"]);
    for (const view of ["public", "health"] as const) {
      expect(JSON.stringify(emby(view))).not.toMatch(/Example Show|Living Dead/);
      expect(JSON.stringify(books(view))).not.toMatch(/Time Machine|Wells/);
    }
    for (const seen of [emby, books].flatMap((s) => [s("member"), s("admin")])) expect(JSON.stringify(seen)).not.toMatch(/admin|172\.17|recipe|second/);
  });

  it("keeps a lighter one's counts for a member while nothing plays, and says so of a paused one", () => {
    const read = (sessions: unknown[]) =>
      tileContent(entry("emby", mapLiteSnapshot(LITE_CATALOG.emby, { info: { Version: "4" }, sessions, counts: { MovieCount: 812, SeriesCount: 143 } })), NOW, "member");
    expect(read([{ UserName: "sam", PlayState: { IsPaused: false } }])).toMatchObject({ center: "0", caption: "streams", lines: ["Movies 812", "Shows 143"] });
    const session = (item: object, over: object = {}) => ({ UserName: "sam", NowPlayingItem: item, PlayState: { PlayMethod: "Transcode", ...over } });
    const song = session({ Name: "First Song", AlbumArtist: "The Example Band", ProductionYear: 2020, Type: "Audio" });
    expect(read([session({ Name: "Channel 4", Type: "TvChannel" }, { IsPaused: true }), song, session({ Name: "Special", SeriesName: "Example Show", Type: "Episode" })])).toMatchObject({
      lines: ["The Example Band · First Song", "Example Show · Special", "and 1 more"],
      arc: "3 of 3 transcoding",
    });
    expect(read([session({ Name: "Channel 4", Type: "TvChannel" }, { IsPaused: true })]).lines).toEqual(["Channel 4 · paused"]);
    expect(read([session({})]).lines).toEqual(["(untitled)"]);
  });

  // #1170: a paused film was listed among what's playing, and a long title
  // arrived cut, with the tile's room to spare.
  it("lists a paused stream after those playing, saying so, and leaves a long title whole", () => {
    const long = "A Series With A Rather Long Name · S02E07 · The Long Night";
    const sessions = [
      { title: "Arrival (2016)", user: L("user"), playback: "direct", paused: true, progress: 1, player: "p", remote: false },
      { title: long, user: L("user"), playback: "direct", paused: false, progress: 1, player: "p", remote: false },
    ];
    const view = tileContent(entry("jellyfin", { ...(SNAPSHOTS.jellyfin as object), streamCount: 2, transcodeCount: 0, sessions }), NOW, "member");
    expect(view.lines).toEqual([long, "Arrival (2016) · paused", "Direct play"]);
    const tautulli = tileContent(
      entry("tautulli", { streamCount: 1, transcodeCount: 0, totalBandwidthKbps: 0, sessions: [{ title: "Dune: Part Two (2024)", state: "paused" }] }),
      NOW,
      "member"
    );
    expect(tautulli.lines[0]).toBe("Dune: Part Two (2024) · paused");
  });

  // The review of #1165: Tautulli counts streams it can list none of.
  it("says how they play when it has no title to show, not \"and 2 more\" alone", () => {
    const view = tileContent(entry("tautulli", { streamCount: 2, transcodeCount: 0, totalBandwidthKbps: 0, sessions: [] }), NOW, "member");
    expect(view.lines).toEqual(["Direct play"]);
  });

  it("an offline tile tells members nothing about why", () => {
    expect(JSON.stringify(tileContent(entry("plex", null, L("http://10.0.0.5 refused")), NOW, "member"))).not.toContain("LEAK");
  });

  // Its try-out: a service answering 404 read "offline" to Sam.
  it("says a service that answers wrongly isn't working, not that it's offline, and never why", () => {
    for (const error of ["HTTP 404", "Sign-in refused — check the API key"]) {
      const view = tileContent(entry("plex", null, error), NOW, "member");
      expect(view).toMatchObject({ center: "!", caption: "not working", alert: true, lines: ["It answers, but not as it should"] });
    }
    // #1180: a tile for everyone said "Can't reach" of one that answered.
    // It says neither, in words true of any failure.
    for (const error of ["HTTP 404", "Couldn't connect", L("http://10.0.0.5 refused")]) {
      expect(tileContent(entry("plex", null, error), NOW, "public")).toMatchObject({
        center: "!",
        caption: "",
        alert: true,
        lines: ["Not available right now"],
      });
    }
    expect(tileContent(entry("plex", null, "Couldn't connect"), NOW, "member")).toMatchObject({ caption: "out of reach", lines: ["CtrlCenter can’t reach it"] });
  });
});

describe("integrationTiles", () => {
  const sonarr = integrationSchema.parse({ id: "sonarr", type: "sonarr", url: "http://s", apiKey: "k" });
  // The Media page off, so nobody but an admin sees what's coming up.
  const NO_MEDIA = { enabled: false, integrations: [] };
  const qbit = integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://q" });
  const tile = (id: string, integration: string, visibility: "admin" | "members" | "public"): InstanceOf<"integration"> => ({
    ...newInstance("integration", id),
    integration,
    visibility,
  });
  const entry = (i: typeof sonarr) => ({
    id: i.id,
    type: i.type,
    label: "x",
    configured: true,
    enabled: true,
    urlSet: true,
    actionsAllowed: false,
    data: SNAPSHOTS[i.type],
    error: null,
    at: NOW,
  });

  it("gives a guest only the public tiles, as public views without links", async () => {
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map(entry));
    const out = await integrationTiles(
      [tile("pub", "sonarr", "public"), tile("priv", "qb", "admin")],
      [sonarr, qbit],
      { access: asWho("visitor"), now: NOW }
    );
    expect(Object.keys(out)).toEqual(["pub"]);
    expect(out.pub.href).toBeUndefined();
    expect(JSON.stringify(out)).not.toContain("LEAK");
    // The admin-only integration was never even polled for the guest.
    expect(getMonitorSnapshot.mock.calls[0][0].map((i: { id: string }) => i.id)).toEqual(["sonarr"]);
  });

  it("gives the admin every tile in full, with its Monitor link (#1178)", async () => {
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map(entry));
    const out = await integrationTiles(
      [tile("pub", "sonarr", "public"), tile("priv", "qb", "admin")],
      [sonarr, qbit],
      { access: asWho("admin"), now: NOW }
    );
    expect(out.priv).toMatchObject({ label: "qBittorrent", href: "/admin/integrations/qb", state: "live" });
    expect(JSON.stringify(out.priv)).toContain("LEAK");
    // An admin gets everything, a tile for everyone too.
    expect(out.pub).toMatchObject({ href: "/admin/integrations/sonarr" });
    expect(JSON.stringify(out.pub)).toContain("LEAK");
  });

  // #1232: a card set to be a list is one only for those who may read its
  // names. Everyone else's has nothing of it, nor a sign that there is one.
  it("gives a list to whoever may read its names, and the tile to the rest", async () => {
    listedContainers.mockResolvedValue({ 1: [{ name: L("boxed"), state: "exited", status: "Exited (1)", health: "stopped" }] });
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map(entry));
    const all = LISTING_IDS.map((type) => integrationSchema.parse({ id: type, type, url: "http://s" }));
    const cards = all.map((i) => ({ ...tile(`${i.id}-card`, i.id, "public"), view: "list" as const }));
    const given = async (access: ReturnType<typeof asWho>) => integrationTiles(cards, all, { access, now: NOW, lists: NO_MEDIA });
    const listed = (out: Awaited<ReturnType<typeof given>>) => all.filter((i) => out[`${i.id}-card`].list).map((i) => i.id);

    const admin = await given(asWho("admin"));
    expect(listed(admin)).toEqual(LISTING_IDS);
    expect(admin["portainer-card"].list!.rows[0].title).toBe(L("boxed"));
    expect(listedContainers).toHaveBeenCalledTimes(1);

    const member = await given(asWho("member"));
    expect(listed(member)).toEqual(PLAYING_IDS);
    const playing = await given({ who: "member", can: new Set<Permission>(["counts", "playing"]) });
    expect(listed(playing)).toEqual(PLAYING_IDS);
    for (const out of [member, playing]) for (const i of all) expect([...new Set(JSON.stringify(out[`${i.id}-card`]).match(/LEAK-[\w-]+/g) ?? [])].filter((x) => x !== L("title"))).toEqual([]);

    for (const access of [asWho("visitor"), { who: "member" as const, can: new Set<Permission>(["counts", "health"]) }]) {
      const out = await given(access);
      expect(listed(out)).toEqual([]);
      expect(JSON.stringify(out)).not.toMatch(/LEAK|"list"/);
      for (const c of cards) expect(viewFor(c, all, access, NO_MEDIA)).toBe("glance");
    }
    // Portainer was never asked for its containers' names for any of them.
    expect(listedContainers).toHaveBeenCalledTimes(1);
  });

  // The maintainer, December 29 (#1487): a member who may see what Sonarr and
  // Radarr have coming on the calendar gets it as a list, once the card is
  // open to members. Nobody else does.
  describe("what's coming up on Sonarr and Radarr", () => {
    const radarr = integrationSchema.parse({ id: "radarr", type: "radarr", url: "http://r", apiKey: "k" });
    const media = { enabled: true, integrations: ["sonarr", "radarr"] };
    const card = (visibility: "admin" | "members" | "public", id = "sonarr") => ({ ...tile("c", id, visibility), view: "list" as const });
    const can = (who: "member" | "visitor", ...given: Permission[]) => ({ who, can: new Set<Permission>(given) });
    const withIt = can("member", "counts", "mediaPage");
    const shown = async (w: ReturnType<typeof card>, access: ReturnType<typeof asWho>, rules: { enabled: boolean; integrations: string[] } = media) => {
      getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map(entry));
      const out = (await integrationTiles([w], [sonarr, radarr], { access, now: NOW, lists: rules })).c;
      // What says whether it's a list agrees with what's sent.
      expect(viewFor(w, [sonarr, radarr], access, rules)).toBe(out?.list ? "list" : "glance");
      return out;
    };

    it("goes to a member with the permission, as the calendar has it", async () => {
      for (const visibility of ["members", "public"] as const) {
        const out = await shown(card(visibility), withIt);
        expect(out.list!.rows).toEqual([{ key: `0-${L("series")}-${L("episode")}`, title: L("series"), lead: "day", facts: [L("episode")], at: NOW + 3600_000 }]);
        expect((await shown(card(visibility, "radarr"), withIt)).list!.rows[0]).toMatchObject({ title: L("movie"), whole: true });
        // Nothing else of the service: what landed, or what's wrong with it.
        expect([...new Set(JSON.stringify(out).match(/LEAK-[a-z]+/g))].sort()).toEqual([L("episode"), L("series")].sort());
      }
      // Members have the permission unless an admin took it.
      expect((await shown(card("members"), asWho("member"))).list).toBeDefined();
    });
    it("doesn't go to a member without it", async () => {
      const out = await shown(card("members"), can("member", "counts", "calendarPage", "playing", "health"));
      expect(out.list).toBeUndefined();
      expect(JSON.stringify(out)).not.toContain("LEAK");
    });
    it("doesn't go to a visitor, whatever they may see", async () => {
      for (const access of [asWho("visitor"), can("visitor", "counts", "calendarPage", "mediaPage", "playing", "health")]) {
        const out = await shown(card("public"), access);
        expect(out.list).toBeUndefined();
        expect(JSON.stringify(out)).not.toContain("LEAK");
      }
    });
    it("doesn't go to a member while the card isn't open to them, or without the card's own permission", async () => {
      expect(await shown(card("admin"), withIt)).toBeUndefined();
      expect(await shown(card("members"), can("member", "mediaPage"))).toBeUndefined();
      expect((await shown(card("admin"), asWho("admin"))).list).toBeDefined();
    });
    it("doesn't go to a member while the calendar has none of it: the Media page off, or fed by another", async () => {
      for (const rules of [{ enabled: false, integrations: ["sonarr"] }, { enabled: true, integrations: [] }, { enabled: true, integrations: ["radarr"] }]) {
        const out = await shown(card("members"), withIt, rules);
        expect(out.list).toBeUndefined();
        expect(JSON.stringify(out)).not.toContain("LEAK");
        // An admin's goes by none of it.
        expect((await shown(card("members"), asWho("admin"), rules)).list).toBeDefined();
      }
    });
  });

  it("builds a list only where it's asked for, for a card set to be one of a kind that has one", async () => {
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map(entry));
    const docker = integrationSchema.parse({ id: "d", type: "docker", url: "http://d" });
    const pihole = integrationSchema.parse({ id: "a", type: "adguard", url: "http://a" });
    const cards = [tile("t", "d", "admin"), { ...tile("l", "d", "admin"), view: "list" as const }, { ...tile("n", "a", "admin"), view: "list" as const }];
    const opts = { access: asWho("admin"), now: NOW };
    const lists = (out: Awaited<ReturnType<typeof integrationTiles>>) => Object.keys(out).filter((id) => out[id].list);
    expect(lists(await integrationTiles(cards, [docker, pihole], { ...opts, lists: NO_MEDIA }))).toEqual(["l"]);
    // An ambient kiosk's are tiles.
    expect(lists(await integrationTiles(cards, [docker, pihole], opts))).toEqual([]);
    expect(cards.map((c) => viewFor(c, [docker, pihole], opts.access, NO_MEDIA))).toEqual(["glance", "list", "glance"]);
    expect(viewFor({ integration: "gone", view: "list", visibility: "admin" }, [docker], opts.access, NO_MEDIA)).toBe("glance");
    // Nor does one that isn't theirs say it's a list.
    const plex = integrationSchema.parse({ id: "p", type: "plex", url: "http://p" });
    const card = (visibility: "admin" | "members") => ({ integration: "p", view: "list" as const, visibility });
    expect(viewFor(card("members"), [plex], asWho("member"), NO_MEDIA)).toBe("list");
    expect(viewFor(card("admin"), [plex], asWho("member"), NO_MEDIA)).toBe("glance");
  });

  it("doesn't ask a Portainer that isn't answering, or whose containers all run, for their names", async () => {
    const portainer = integrationSchema.parse({ id: "p", type: "portainer", url: "http://p" });
    const card = { ...tile("p", "p", "admin"), view: "list" as const };
    const read = async (over: object) => {
      getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map((i) => ({ ...entry(i), ...over })));
      return (await integrationTiles([card], [portainer], { access: asWho("admin"), now: NOW, lists: NO_MEDIA })).p.list;
    };
    expect((await read({ error: "Couldn't connect" }))!.rows[0]).toMatchObject({ title: L("endpoint"), facts: ["1 stopped", "1 keeps restarting", "its containers couldn't be listed"] });
    const env = { id: 1, name: "den", running: 4, stopped: 0, unhealthy: 0, total: 4, hasSnapshot: true };
    expect(await read({ data: { endpoints: [env], totals: env } })).toEqual({ of: "Containers", rows: [], empty: "All 4 containers are running" });
    expect(listedContainers).not.toHaveBeenCalled();
  });

  // #1171's review: each of a board's tiles is read alone, and a Gluetun's
  // read lost the client it guards, which its admin tile says.
  it("reads what an admin's Gluetun guards with it, and not for anyone else", async () => {
    const vpn = integrationSchema.parse({ id: "vpn", type: "gluetun", url: "http://g" });
    getMonitorSnapshot.mockImplementation(async (list: (typeof qbit)[]) => list.map((i) => ({ ...entry(i), data: null, error: "Couldn't connect" })));
    const tiles = [tile("g", "vpn", "public")];
    await integrationTiles(tiles, [vpn, qbit], { access: asWho("admin"), now: NOW });
    expect(getMonitorSnapshot.mock.lastCall![0].map((i: { id: string }) => i.id)).toEqual(["vpn", "qb"]);
    // Under the names they have among all there are: "qBittorrent 2".
    expect(getMonitorSnapshot.mock.lastCall![2]).toEqual({ all: [vpn, qbit], ports: true });
    const admin = await integrationTiles(tiles, [vpn, qbit], { access: asWho("admin"), now: NOW });
    expect(Object.keys(admin)).toEqual(["g"]);
    for (const who of ["visitor", "member"] as const) {
      await integrationTiles(tiles, [vpn, qbit], { access: asWho(who), now: NOW });
      expect(getMonitorSnapshot.mock.lastCall![0].map((i: { id: string }) => i.id)).toEqual(["vpn"]);
      expect(getMonitorSnapshot.mock.lastCall![2]).toMatchObject({ ports: false });
    }
  });

  // #1169: a member or a visitor got a dashed "Off · Turned off" tile they
  // could do nothing with.
  it("leaves a turned-off or unset integration's tile to the admin", async () => {
    const off = integrationSchema.parse({ id: "off", type: "sonarr", url: "http://s", apiKey: "k", enabled: false });
    const unset = integrationSchema.parse({ id: "unset", type: "qbittorrent", url: "" });
    getMonitorSnapshot.mockImplementation(async (list: (typeof off)[]) =>
      list.map((i) => ({ ...entry(i), configured: false, enabled: i.enabled, urlSet: i.url !== "", data: null }))
    );
    const tiles = [tile("o", "off", "public"), tile("u", "unset", "members")];
    for (const who of ["visitor", "member"] as const) {
      expect(await integrationTiles(tiles, [off, unset], { access: asWho(who), now: NOW })).toEqual({});
    }
    const admin = await integrationTiles(tiles, [off, unset], { access: asWho("admin"), now: NOW });
    expect(admin.o).toMatchObject({ state: "disabled", lines: ["Turned off"] });
    expect(admin.u).toMatchObject({ state: "unconfigured" });
  });

  // #1442: its page, as a full one's does, and nowhere for anyone else.
  it("sends the admin to a lighter integration's page", async () => {
    const deluge = integrationSchema.parse({ id: "deluge", type: "deluge", url: "http://d", password: "p" });
    getMonitorSnapshot.mockImplementation(async (list: (typeof deluge)[]) => list.map((i) => ({ ...entry(i), data: null, error: "Couldn't connect" })));
    const tiles = [tile("d", "deluge", "public")];
    expect((await integrationTiles(tiles, [deluge], { access: asWho("admin"), now: NOW })).d).toMatchObject({ href: "/admin/integrations/deluge" });
    expect((await integrationTiles(tiles, [deluge], { access: asWho("visitor"), now: NOW })).d.href).toBeUndefined();
  });

  // #804: the board's Sonarr tile showed a green dot with an indexer down;
  // #1165's try-out: a members' tile said "1 torrent has errored" beside one.
  it("marks a tile whose trouble is all amber for anyone signed in, and leaves a visitor's as it was", async () => {
    const warning = { upcoming: [], recent: [], health: [{ type: "warning", message: L("Indexer Nyaa is unavailable") }] };
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map((i) => ({ ...entry(i), data: warning })));
    const widgets = [tile("pub", "sonarr", "public"), tile("mem", "sonarr", "members"), tile("priv", "sonarr", "admin")];
    const admin = await integrationTiles(widgets, [sonarr], { access: asWho("admin"), now: NOW });
    expect([admin.pub.warn, admin.mem.warn, admin.priv.warn]).toEqual([true, true, true]);
    const member = await integrationTiles(widgets, [sonarr], { access: asWho("member"), now: NOW });
    expect([member.pub.warn, member.mem.warn]).toEqual([true, true]);
    expect(member.pub.lines).toContain("1 warning");
    expect(JSON.stringify(member)).not.toContain("LEAK");
    // Not what a visitor learns of a service's health (#935, #1176).
    const visitor = await integrationTiles(widgets, [sonarr], { access: asWho("visitor"), now: NOW });
    expect(visitor.pub.warn).toBeUndefined();
    expect(visitor.pub.lines).not.toContain("1 warning");
    expect(JSON.stringify(visitor)).not.toContain("LEAK");
    // The fixtures' Sonarr has a health error: red, not amber.
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map(entry));
    const red = await integrationTiles([tile("mem", "sonarr", "members")], [sonarr], { access: asWho("member"), now: NOW });
    expect(red.mem).toMatchObject({ alert: true });
    expect(red.mem.warn).toBeUndefined();
  });

  // Its second try-out: qBittorrent's members' tile went amber over
  // "5 seeding · 1 paused", with nothing saying why.
  it("says why a members' tile is amber by count, naming nothing", async () => {
    const errored = {
      ...(SNAPSHOTS.qbittorrent as object),
      counts: { total: 7, downloading: 0, seeding: 5, paused: 1, errored: 2 },
      errored: [{ hash: "h1", name: L("torrent-a") }, { hash: "h2", name: L("torrent-b") }],
      stalled: [],
    };
    getMonitorSnapshot.mockImplementation(async (list: (typeof qbit)[]) => list.map((i) => ({ ...entry(i), data: errored })));
    const widgets = [tile("mem", "qb", "members"), tile("pub", "qb", "public"), tile("priv", "qb", "admin")];
    const member = await integrationTiles(widgets, [qbit], { access: asWho("member"), now: NOW });
    expect(member.mem).toMatchObject({ warn: true });
    expect(member.mem.lines[0]).toBe("2 errored torrents");
    expect(member.mem.lines.length).toBeLessThanOrEqual(3);
    // A tile for everyone the same, for a member (#1178).
    expect(member.pub).toEqual(member.mem);
    expect(JSON.stringify(member)).not.toContain("LEAK");
    // Not a visitor's, which isn't amber (#935, #1176), nor the admin's,
    // whose lines name them.
    const visitor = await integrationTiles(widgets, [qbit], { access: asWho("visitor"), now: NOW });
    expect(visitor.pub.warn).toBeUndefined();
    expect(visitor.pub.lines).not.toContain("2 errored torrents");
    const admin = await integrationTiles(widgets, [qbit], { access: asWho("admin"), now: NOW });
    expect(admin.priv.lines).not.toContain("2 errored torrents");
  });

  // #1176: a visitor's Deluge tile said "1 torrent has errored" beside a
  // green dot. What's worth a look is for those signed in.
  it("leaves a lighter one's amber lines out of a visitor's tile, and keeps its red ones", () => {
    const deluge = (warn: boolean) =>
      ({ id: "d", type: "deluge", label: "x", configured: true, enabled: true, urlSet: true, actionsAllowed: false, error: null, at: NOW,
        data: { fields: [{ label: "Downloading", value: "2", number: 2 }], share: null, trouble: [{ rule: 0, text: "1 torrent has errored", warn }] } }) as unknown as MonitorEntry;
    expect(tileContent(deluge(true), NOW, "public").lines).toEqual(["Connected"]);
    expect(tileContent(deluge(true), NOW, "member").lines).toEqual(["1 torrent has errored"]);
    expect(tileContent(deluge(false), NOW, "public")).toMatchObject({ alert: true, lines: ["1 torrent has errored"] });
  });

  // #1160: a rule's names can be internal addresses. What each lighter
  // service really answered, its names swapped for markers, reaches nobody
  // but an admin, on a tile set to anyone.
  it("tells only an admin which server, check or target a lighter one is about", async () => {
    const dir = path.join(process.cwd(), "lib/services/catalog/checked");
    const snaps = new Map(
      LITE_IDS.flatMap((id) => {
        const { replies } = JSON.parse(readFileSync(path.join(dir, `${id}.json`), "utf8"));
        const data = mapLiteSnapshot(LITE_CATALOG[id], replies);
        const marked = (list: typeof data.trouble = []) => list.map((t) => (t.names ? { ...t, names: L(t.names), found: t.found?.map(L) } : t));
        const news = marked(data.news);
        return [...data.trouble, ...news].some((t) => t.names) ? [[id, { ...data, trouble: marked(data.trouble), news }] as const] : [];
      })
    );
    expect([...snaps.keys()].sort()).toEqual(["autobrr", "beszel", "caddy", "gatus", "grafana", "healthchecks", "lidarr", "paperless", "peanut", "prometheus", "prowlarr", "sabnzbd", "traefik", "uptimekuma", "wud"]);
    const list = [...snaps.keys()].map((type) => integrationSchema.parse({ id: type, type, url: "http://x", apiKey: "k" }));
    getMonitorSnapshot.mockImplementation(async (wanted: typeof list) => wanted.map((i) => ({ ...entry(i as typeof sonarr), data: snaps.get(i.type as LiteServiceId) })));
    const tiles = list.flatMap((i) => (["public", "members"] as const).map((v) => tile(`${i.id}-${v}`, i.id, v)));
    const visitor = await integrationTiles(tiles, list, { access: asWho("visitor"), now: NOW });
    const member = await integrationTiles(tiles, list, { access: asWho("member"), now: NOW });
    expect(Object.keys(visitor)).toHaveLength(list.length);
    expect(Object.keys(member)).toHaveLength(tiles.length);
    expect(JSON.stringify([visitor, member])).not.toContain("LEAK");
    const admin = await integrationTiles(tiles, list, { access: asWho("admin"), now: NOW });
    for (const i of list) expect(JSON.stringify(admin[`${i.id}-public`]), i.id).toContain("LEAK");
  });

  it("skips a tile with no integration picked, or a gone one, without polling", async () => {
    const out = await integrationTiles([tile("a", "", "public"), tile("b", "gone", "public")], [sonarr], {
      access: asWho("admin"),
      now: NOW,
    });
    expect(out).toEqual({});
    expect(getMonitorSnapshot).not.toHaveBeenCalled();
  });

  it("knows which tiles a guest may receive", () => {
    expect(shownToGuests(tile("a", "s", "public"))).toBe(true);
    expect(shownToGuests(tile("a", "s", "members"))).toBe(false);
    expect(shownToGuests(tile("a", "s", "admin"))).toBe(false);
  });

  // #1165
  it("knows which tiles each viewer may receive", () => {
    const seen = (who: "admin" | "member" | "visitor") =>
      (["admin", "members", "public"] as const).filter((v) => tileShownTo(tile("a", "s", v), asWho(who)));
    expect(seen("visitor")).toEqual(["public"]);
    expect(seen("member")).toEqual(["members", "public"]);
    expect(seen("admin")).toEqual(["admin", "members", "public"]);
  });

  // #1165's try-out: Tautulli set to Everyone gave a member less than set
  // to Members. The maintainer's ladder (#1178): Everyone, Members and
  // Admins nest, and each viewer sees any tile at their own level.
  it("builds a tile at the viewer's level, whatever it's set to", () => {
    expect((["visitor", "member", "admin"] as const).map((who) => viewOf(asWho(who)))).toEqual(["public", "member", "admin"]);
  });

  it("gives a member the members' tile without a link, amber when it's worth a look, and never polls an admin's", async () => {
    const plex = integrationSchema.parse({ id: "plex", type: "plex", url: "http://p", token: "t" });
    const warning = { upcoming: [], recent: [], health: [{ type: "warning", message: L("Indexer Nyaa is unavailable") }] };
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) =>
      list.map((i) => ({ ...entry(i), data: i.type === "sonarr" ? warning : SNAPSHOTS[i.type] }))
    );
    const widgets = [tile("media", "plex", "members"), tile("arr", "sonarr", "members"), tile("priv", "qb", "admin"), tile("all", "plex", "public")];
    const out = await integrationTiles(widgets, [plex, sonarr, qbit], { access: asWho("member"), now: NOW });
    expect(Object.keys(out)).toEqual(["media", "arr", "all"]);
    // The fixture's two streams with one title read, one transcoding.
    // Its third try-out: "and 1 more · 1 transcode" read as the one more.
    expect(out.media).toMatchObject({ center: "2", caption: "streams", lines: ["LEAK-title", "and 1 more"], arc: "1 of 2 transcoding" });
    expect(out.media.href).toBeUndefined();
    expect(out.arr.warn).toBe(true);
    // A tile for everyone shows them the same (#1178); a visitor gets
    // only its counts.
    expect(out.all).toEqual(out.media);
    expect((await integrationTiles(widgets, [plex, sonarr, qbit], { access: asWho("visitor"), now: NOW })).all).toMatchObject({ lines: [], arc: "1 of 2 transcoding" });
    expect(JSON.stringify(out).replaceAll("LEAK-title", "")).not.toContain("LEAK");
    expect(getMonitorSnapshot.mock.calls[0][0].map((i: { id: string }) => i.id)).toEqual(["plex", "sonarr"]);
    // A visitor gets neither.
    getMonitorSnapshot.mockClear();
    expect(await integrationTiles(widgets.slice(0, 2), [plex, sonarr], { access: asWho("visitor"), now: NOW })).toEqual({});
    expect(getMonitorSnapshot).not.toHaveBeenCalled();
    const admin = await integrationTiles(widgets, [plex, sonarr, qbit], { access: asWho("admin"), now: NOW });
    // The admin gets the Monitor's own tile, everything in it (#1178).
    const plexEntry = { ...entry(plex as unknown as typeof sonarr), data: SNAPSHOTS.plex } as MonitorEntry;
    expect(admin.media).toMatchObject({ ...tileContent(plexEntry, NOW, "admin"), href: "/admin/integrations/plex" });
    expect(admin.arr.warn).toBe(true);
  });

  // #1183: what a viewer sees of a tile is their set's to say, tile by tile.
  it("shows each viewer what their set gives, and doesn't read a tile their set has no counts for", async () => {
    const plex = integrationSchema.parse({ id: "plex", type: "plex", url: "http://p", token: "t" });
    const warning = { upcoming: [], recent: [], health: [{ type: "warning", message: L("Indexer Nyaa is unavailable") }] };
    getMonitorSnapshot.mockImplementation(async (list: (typeof sonarr)[]) => list.map((i) => ({ ...entry(i), data: i.type === "sonarr" ? warning : SNAPSHOTS[i.type] })));
    const widgets = [tile("media", "plex", "public"), tile("arr", "sonarr", "public"), tile("theirs", "plex", "members")];
    const as = (who: "member" | "visitor", ...can: Permission[]) => integrationTiles(widgets, [plex, sonarr], { access: { who, can: new Set(can) }, now: NOW });

    const playing = await as("visitor", "counts", "playing");
    expect(Object.keys(playing)).toEqual(["media", "arr"]);
    expect(playing.media.lines).toEqual(["LEAK-title", "and 1 more"]);
    expect(playing.arr.warn).toBeUndefined();
    expect(playing.arr.lines).not.toContain("1 warning");

    const health = await as("visitor", "counts", "health");
    expect(health.media.lines).toEqual([]);
    expect(health.arr).toMatchObject({ warn: true });
    expect(health.arr.lines).toContain("1 warning");

    // A member whose set has neither gets a visitor's view, of the tiles that are theirs.
    const plain = await as("member", "counts");
    expect(Object.keys(plain)).toEqual(["media", "arr", "theirs"]);
    expect(plain.theirs.lines).toEqual([]);
    expect(plain.arr.warn).toBeUndefined();
    // Whatever the set, no one, no server and no error is named.
    for (const seen of [playing, health, plain]) expect(JSON.stringify(seen).replaceAll("LEAK-title", "")).not.toContain("LEAK");

    getMonitorSnapshot.mockClear();
    expect(await as("member", "playing", "health")).toEqual({});
    expect(getMonitorSnapshot).not.toHaveBeenCalled();
  });
});
