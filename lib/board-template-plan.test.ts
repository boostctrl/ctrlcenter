import { describe, it, expect } from "vitest";
import { MAX_TEMPLATE_TILES, planBoard, templateLooks } from "./board-template-plan";
import { BOARD_TEMPLATE_IDS, nameForTemplate, templateBlurb, type BoardTemplateId } from "./board-templates";
import { phoneWidgets, type LayoutWidget } from "./layout";
import { configSchema, widgetInstancesUpdateSchema, type Config } from "./schema";

// What a board template puts on a new board (#827), from what the site has.
const plan = (template: BoardTemplateId, config: Config) => {
  let n = 0;
  return planBoard(template, config, (type) => `${type}-t${++n}`);
};
const site = (over: Record<string, unknown> = {}) => configSchema.parse(over);
const integration = (type: string, over: Record<string, unknown> = {}) => ({ id: type, type, url: `http://${type}.lan`, ...over });
const kinds = (p: ReturnType<typeof plan>) => p.widgets.map((w) => (w.type === "integration" ? `tile:${w.integration}` : w.type));
const app = (id: string, name: string, over: Record<string, unknown> = {}) => ({ id, name, url: `http://${id}.lan`, ...over });

describe("planBoard", () => {
  it("places every card it makes once, each valid as an admin would save it", () => {
    const config = site({ integrations: [integration("plex"), integration("sonarr"), integration("pihole")], settings: { media: { enabled: true, who: "everyone", integrations: ["plex", "sonarr"] } } });
    for (const id of BOARD_TEMPLATE_IDS) {
      const p = plan(id, config);
      expect(p.sections.map((r) => r.widget)).toEqual(p.widgets.map((w) => w.id));
      expect(widgetInstancesUpdateSchema.safeParse(p.widgets).success).toBe(true);
    }
    expect(plan("empty", config).widgets).toEqual([]);
  });

  it("makes media and download tiles for the integrations that are on, for admins until said otherwise", () => {
    const p = plan("media", site({ integrations: [integration("pihole"), integration("sonarr"), integration("plex"), integration("radarr", { enabled: false }), integration("jellyfin", { url: "" })] }));
    expect(kinds(p)).toEqual(["tile:plex", "tile:sonarr"]);
    expect(p.widgets.every((w) => w.type === "integration" && w.visibility === "admin")).toBe(true);
  });

  // #1294: each took a change of its own.
  it("lets those said see Media's tiles, and never the Lab's", () => {
    const config = site({ integrations: [integration("plex"), integration("pihole")] });
    const seen = (template: BoardTemplateId) => planBoard(template, config, (type) => type, "members").widgets.flatMap((w) => (w.type === "integration" ? [w.visibility] : []));
    expect(seen("media")).toEqual(["members"]);
    expect(seen("lab")).toEqual(["admin"]);
  });

  it("fills every row of tiles, however many there are (#1294)", () => {
    const some = ["plex", "jellyfin", "emby", "seerr", "sonarr", "radarr"].map((t) => integration(t));
    const spans = (n: number) => plan("media", site({ integrations: some.slice(0, n) })).sections.map((r) => r.span);
    expect([1, 2, 3, 4, 5, 6].map(spans)).toEqual([[24], [12, 12], [8, 8, 8], [12, 12, 12, 12], [8, 8, 8, 12, 12], [8, 8, 8, 8, 8, 8]]);
  });

  // Two of its six went under System stats, and the last had a row to itself.
  it("fills the Lab's rows too, past the tiles that go under System stats (#1294)", () => {
    const integrations = ["truenas", "unraid", "proxmox", "portainer", "pihole", "homeassistant"].map((t) => integration(t));
    const spans = (apps: number, statusChecks = true) => {
      const p = plan("lab", site({ integrations, apps: Array.from({ length: apps }, (_, i) => app(`a${i}`, `App ${i}`)), settings: { statusChecks } }));
      return p.sections.filter((_, i) => p.widgets[i].type === "integration").map((r) => r.span);
    };
    expect(spans(17)).toEqual([8, 8, 12, 12, 12, 12]);
    expect(spans(8)).toEqual([8, 8, 8, 8, 12, 12]);
    expect(spans(3)).toEqual([8, 8, 8, 8, 8, 8]);
    expect(spans(17, false)).toEqual([8, 8, 8, 8, 8, 8]);
  });

  it("has the time under the weather on a phone, for a family (#1294)", () => {
    const p = plan("family", site());
    const row = (id: string) => ({ id, type: p.widgets.find((w) => w.id === id)!.type, span: 24, hidden: false }) as LayoutWidget;
    expect(phoneWidgets(p.sections.map((r) => row(r.widget)), p.phone).map((w) => w.type)).toEqual(["weather", "clock", "calendar", "notes", "favorites", "apps"]);
    expect(BOARD_TEMPLATE_IDS.filter((id) => plan(id, site()).phone)).toEqual(["family"]);
  });

  it("shares the tiles' places between the clusters", () => {
    const media = ["plex", "jellyfin", "emby", "tautulli", "seerr", "immich", "komga"].map((t) => integration(t));
    const p = plan("media", site({ integrations: [...media, integration("sonarr"), integration("radarr")] }));
    expect(p.widgets).toHaveLength(MAX_TEMPLATE_TILES);
    expect(kinds(p)).toContain("tile:sonarr");
    expect(kinds(p)).toContain("tile:radarr");
  });

  it("takes one of each kind before a second, and Tautulli after what Plex shows", () => {
    const p = plan("media", site({ integrations: [integration("plex"), integration("tautulli"), integration("jellyfin"), integration("sonarr"), { ...integration("sonarr"), id: "sonarr4k" }, integration("radarr"), integration("qbittorrent")] }));
    expect(kinds(p)).toEqual(["tile:plex", "tile:jellyfin", "tile:tautulli", "tile:sonarr", "tile:radarr", "tile:qbittorrent"]);
  });

  it("leaves the lab's groups of apps off a family's board", () => {
    const groups = [{ id: "infra", name: "Infra" }, { id: "home", name: "House" }];
    const apps = [app("a", "Proxmox", { group: "infra" }), app("b", "Recipes", { group: "home" })];
    const shown = (config: Config) => plan("family", config).widgets.flatMap((w) => (w.type === "apps" ? [[w.title, w.filter.group]] : []));
    expect(shown(site({ groups, apps }))).toEqual([["House", "home"]]);
    // Nothing to leave out, or nothing left: all of them, on one card.
    expect(shown(site({ groups, apps: [apps[1]] }))).toEqual([["", ""]]);
    expect(shown(site({ apps }))).toEqual([["", ""]]);
  });

  it("leaves one tile to set up when nothing is connected", () => {
    expect(kinds(plan("media", site()))).toEqual(["tile:"]);
    expect(kinds(plan("lab", site()))).toEqual(["status", "systemStats", "tile:"]);
  });

  it("adds the Media page's rows only when the page is on and something feeds them", () => {
    const integrations = [integration("plex"), integration("sonarr"), integration("radarr")];
    expect(kinds(plan("media", site({ integrations })))).not.toContain("mediaAdded");
    const p = plan("media", site({ integrations, settings: { media: { enabled: true, who: "members", integrations: ["sonarr", "radarr"] } } }));
    expect(kinds(p)).toEqual(["tile:plex", "tile:sonarr", "tile:radarr", "mediaEpisodes", "mediaFilms"]);
    expect(p.sections.slice(-2).map((r) => r.span)).toEqual([12, 12]);
  });

  it("keeps the apps card to the group, or the tag, most of them are in", () => {
    const groups = [{ id: "watch", name: "Watch" }, { id: "misc", name: "Misc" }];
    const apps = [
      app("a", "Plex", { group: "watch" }),
      app("b", "My films", { group: "watch", icon: "radarr" }),
      app("c", "Sonarr", { group: "misc" }),
      app("d", "Router", { group: "misc" }),
      app("e", "Wiki", { group: "misc" }),
    ];
    const card = plan("media", site({ groups, apps })).widgets.at(-1);
    expect(card).toMatchObject({ type: "apps", title: "Watch", filter: { group: "watch", tag: "" } });
    const tagged = plan("media", site({ apps: [app("a", "Plex", { tags: ["tv"] }), app("b", "Wiki")] })).widgets.at(-1);
    expect(tagged).toMatchObject({ type: "apps", filter: { group: "", tag: "tv" } });
    expect(plan("media", site({ apps })).widgets.some((w) => w.type === "apps")).toBe(false);
  });

  it("makes the lab private, as it shows the server's figures, and no other", () => {
    expect(BOARD_TEMPLATE_IDS.filter((id) => plan(id, site()).visibility === "private")).toEqual(["lab"]);
  });

  it("takes a calendar's address only from one everyone sees, that doesn't sign in", () => {
    const withCalendar = (calendar: Record<string, unknown>, visibility = "public", row: Record<string, unknown> = {}) =>
      site({
        widgets: [{ id: "cal", type: "calendar", url: "https://cal.lan/a.ics", ...calendar }],
        boards: [{ id: "home", name: "Home", visibility, layout: { sections: [{ widget: "cal", ...row }] } }],
      });
    const url = (config: Config) => (plan("family", config).widgets.find((w) => w.type === "calendar") as { url: string }).url;
    expect(url(withCalendar({}))).toBe("https://cal.lan/a.ics");
    expect(url(withCalendar({}, "private"))).toBe("");
    expect(url(withCalendar({}, "public", { hidden: true }))).toBe("");
    expect(url(withCalendar({ username: "ada" }))).toBe("");
    expect(url(withCalendar({ password: "x" }))).toBe("");
    // Nor from one that's for members on a board everyone can open (#1235).
    expect([url(withCalendar({ visibility: "members" })), url(withCalendar({ visibility: "admin" }))]).toEqual(["", ""]);
  });

  it("starts the offices with the clocks everyone sees, else the site's own zone first", () => {
    const zones = (config: Config) => (plan("office", config).widgets.find((w) => w.type === "worldClocks") as { items: { timeZone: string }[] }).items.map((i) => i.timeZone);
    expect(zones(site({ settings: { timezone: "Europe/Paris" } }))).toEqual(["Europe/Paris", "America/New_York", "Europe/London"]);
    expect(zones(site({ settings: { timezone: "Asia/Tokyo" } }))).toEqual(["Asia/Tokyo", "America/New_York", "Europe/London"]);
    expect(
      zones(site({ widgets: [{ id: "wc", type: "worldClocks", items: [{ label: "Oslo", timeZone: "Europe/Oslo" }] }], boards: [{ id: "home", name: "Home", layout: { sections: [{ widget: "wc" }] } }] }))
    ).toEqual(["Europe/Oslo"]);
  });
});

describe("templateLooks (#1294)", () => {
  it("has each template's cards by name and width, whose calendar it takes, and the tiles there's a choice of", () => {
    const looks = templateLooks(
      site({
        integrations: [integration("plex"), integration("pihole")],
        widgets: [{ id: "cal", type: "calendar", url: "https://cal.lan/secret.ics" }],
        boards: [{ id: "home", name: "Hall", layout: { sections: [{ widget: "cal" }] } }],
      })
    );
    expect(looks.empty).toEqual({ cards: [] });
    expect(looks.media).toEqual({ cards: [{ name: "Plex", span: 24 }], tiles: 1 });
    expect(looks.lab).toEqual({ cards: [{ name: "Status", span: 16, waits: true }, { name: "System stats", span: 8 }, { name: "Pi-hole", span: 24 }] });
    expect([looks.family.calendarOn, looks.office.calendarOn]).toEqual(["Hall", "Hall"]);
    expect(looks.office.cards.map((c) => c.name)).toEqual(["Announcements", "Our offices", "Calendar", "Status", "Links"]);
    // Its address is the server's.
    expect(JSON.stringify(looks)).not.toContain("secret");
    expect(looks.family.noCalendar).toBeUndefined();
    expect(templateLooks(site()).family.calendarOn).toBeUndefined();
  });

  // A household's calendar was for members: the form drew "Calendar" and said
  // nothing, and the board had one without an event.
  it("says why a calendar starts without the site's events, and never its address", () => {
    const CAL = { id: "cal", type: "calendar", url: "https://cal.lan/secret.ics" };
    const board = (id: string, over: Record<string, unknown> = {}) => ({ id, name: id === "home" ? "Hall" : "Kitchen", layout: { sections: [{ widget: "cal" }] }, ...over });
    const why = (over: Record<string, unknown>) => {
      const looks = templateLooks(site(over));
      expect(JSON.stringify(looks)).not.toContain("secret");
      expect(looks.office.noCalendar).toEqual(looks.family.noCalendar);
      expect(looks.family.calendarOn).toBeUndefined();
      return [looks.family.noCalendar, templateBlurb("family", true, looks.family).split("until you change that. ")[1]];
    };
    expect(why({ boards: [board("home")] })).toEqual([{ why: "none" }, "Its calendar has no events until you give it an address, in its settings."]);
    const notForAll = "The calendar on Hall isn't shown to everyone, as this board is, so this board's starts without its events: give it an address in its settings.";
    expect(why({ widgets: [{ ...CAL, visibility: "members" }], boards: [board("home")] })).toEqual([{ why: "notForAll", on: "Hall" }, notForAll]);
    expect(why({ widgets: [CAL], boards: [board("home", { visibility: "private" })] })).toEqual([{ why: "notForAll", on: "Hall" }, notForAll]);
    expect(why({ widgets: [{ ...CAL, username: "me", password: "p" }], boards: [board("den", { visibility: "private" }), board("home")] })).toEqual([
      { why: "signsIn", on: "Hall" },
      "The calendar on Hall signs in, and its password isn't copied, so this board's starts without its events: give it an address in its settings.",
    ]);
    expect(why({ widgets: [CAL], boards: [{ id: "home", name: "Hall", layout: { sections: [] } }] })[1]).toMatch(/^Your calendar isn't shown to everyone/);
    // None is made on the others.
    expect(templateLooks(site()).lab.noCalendar).toBeUndefined();
  });

  // It drew a note nobody had written, which isn't on the page.
  it("marks the cards that wait for something to show", () => {
    const waits = (over: Record<string, unknown>, template: BoardTemplateId) => templateLooks(site(over))[template].cards.flatMap((c) => (c.waits ? [c.name] : []));
    expect(waits({}, "family")).toEqual(["Family notes", "Applications"]);
    expect(waits({ apps: [app("a", "Photos")] }, "family")).toEqual(["Family notes"]);
    expect(waits({ apps: [app("a", "Photos")] }, "office")).toEqual(["Announcements", "Links"]);
    expect(waits({ apps: [app("a", "Photos")], bookmarks: [{ id: "b", name: "Bank", url: "https://bank.example" }] }, "office")).toEqual(["Announcements"]);
  });
});

describe("nameForTemplate", () => {
  // It went on promising the Media page's rows while that page is off (#1294).
  it("leaves the Media page out of Media's line while it's off", () => {
    expect(templateBlurb("media", true)).toContain("what's new and coming from the Media page, and your media apps.");
    expect(templateBlurb("media", false)).toMatch(/^Up to six tiles for your media servers and downloads, and your media apps\./);
    expect(templateBlurb("lab", false)).toBe(templateBlurb("lab", true));
  });

  it("names an unnamed board after its template, and leaves a typed name alone", () => {
    expect(nameForTemplate("", "empty", "media")).toBe("Media");
    expect(nameForTemplate("Media", "media", "lab")).toBe("Lab");
    expect(nameForTemplate("Lab", "lab", "empty")).toBe("");
    expect(nameForTemplate("Films", "media", "lab")).toBe("Films");
    expect(nameForTemplate("Media", "empty", "lab")).toBe("Media");
    // Told apart from a board there is.
    expect(nameForTemplate("", "empty", "lab", ["Home", "lab"])).toBe("Lab 2");
    expect(nameForTemplate("Lab 2", "lab", "media", ["Home", "lab"])).toBe("Media");
  });
});
