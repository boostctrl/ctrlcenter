import { describe, it, expect } from "vitest";
import { DASHBOARD_PLACE, PREFERENCES_PLACE, SESSIONS_PLACE, SIGN_IN_PLACE, STATUS_PLACE, lookPlace, siteSearch, type SearchIndex } from "./site-search";
import { ownTargets } from "./admin-search";

// The site bar's search (#640).
const index: SearchIndex = {
  apps: [
    { id: "plex", name: "Plex", subtitle: "Movies and shows", url: "https://plex.example", icon: "", tags: ["media"] },
    { id: "jelly", name: "Jellyfin", subtitle: "Media server", url: "https://jelly.example", icon: "", tags: [] },
    { id: "nas", name: "NAS", subtitle: "Files", url: "https://nas.example", icon: "", tags: [] },
  ],
  bookmarks: [{ id: "hn", name: "Hacker News", url: "https://news.ycombinator.com", icon: "", group: "Reading" }],
  boards: [
    { id: "home", name: "Home", href: "/" },
    { id: "media", name: "Media", href: "/b/media" },
  ],
  pages: [
    { id: "status", name: "Status", href: "/status" },
    { id: "account", name: "My account", href: "/account" },
  ],
  search: { engine: "duckduckgo", customUrl: "", bangs: [{ key: "wiki", url: "https://wiki.example/?q=%s" }] },
};
const shape = (q: string) => siteSearch(q, index).map((g) => [g.name, g.results.map((r) => r.label)]);

describe("siteSearch", () => {
  it("finds nothing for an empty query", () => {
    expect(siteSearch("  ", index)).toEqual([]);
  });

  it("groups apps, bookmarks, boards and pages that match, with the web last", () => {
    expect(shape("media")).toEqual([
      ["Apps", ["Plex", "Jellyfin"]],
      ["Go to", ["Media"]],
      ["The web", ["Search DuckDuckGo for “media”"]],
    ]);
    expect(shape("read")).toEqual([
      ["Bookmarks", ["Hacker News"]],
      ["The web", ["Search DuckDuckGo for “read”"]],
    ]);
    const [apps] = siteSearch("plex", index);
    expect(apps.results[0]).toMatchObject({ kind: "app", href: "https://plex.example", newTab: true, meta: "Movies and shows" });
    const go = siteSearch("stat", index).find((g) => g.name === "Go to")!;
    expect(go.results[0]).toMatchObject({ kind: "page", href: "/status", newTab: false });
  });

  it("puts a page called just that before what only has the word elsewhere (#1146)", () => {
    const pages = [...index.pages, { id: "reading", name: "Reading", href: "/reading" }, { id: "media", name: "Media", href: "/media" }];
    const search = (q: string, over: Partial<SearchIndex> = {}) => siteSearch(q, { ...index, pages, ...over }).map((g) => [g.name, g.results.map((r) => `${r.label} ${r.meta ?? ""}`.trim())]);
    // Hacker News is only in a group called Reading.
    expect(search("Reading").slice(0, 2)).toEqual([["Go to", ["Reading Page"]], ["Bookmarks", ["Hacker News Reading"]]]);
    // Plex by its tag, Jellyfin by its subtitle; the page before a board of its name.
    expect(search("media").slice(0, 2)).toEqual([["Go to", ["Media Page", "Media Board"]], ["Apps", ["Plex Movies and shows", "Jellyfin Media server"]]]);
    // Not for part of its name, nor over an app with the word in its own.
    expect(search("readin")[0][0]).toBe("Bookmarks");
    expect(search("reading", { apps: [{ id: "r", name: "Reading list", subtitle: "", url: "https://r.example", icon: "", tags: [] }] })[0][0]).toBe("Apps");
  });

  // #1260: a member was offered only a search of the web.
  it("finds Preferences by what's chosen there", () => {
    const go = (q: string) => siteSearch(q, { ...index, pages: [...index.pages, PREFERENCES_PLACE] }).find((g) => g.name === "Go to")?.results[0].href;
    // On the row it's about: "location" left the keyboard on the search, some
    // fifteen presses of Tab away.
    const rows = { preferences: "top", Clock: "clock", "24-hour": "clock", "24 hour": "clock", "time zone": "time-zone", timezone: "time-zone", units: "units", location: "weather", "new tab": "open-apps", "week start": "week-start" };
    for (const [q, row] of Object.entries(rows)) expect(go(q), q).toBe(`/account?section=preferences&at=${row}`);
    expect(go("tim")).toBeUndefined();
  });

  // Somebody whose wifi was out was offered only a search of the web.
  it("finds Status by what isn't working, and an announcement by what it says", () => {
    const notices = [
      { id: "a", title: "The Wi-Fi is off on Saturday", body: "From nine to ten." },
      { id: "b", title: "New photos app", body: "Ask Sam for the internet address." },
    ];
    const go = (q: string, over: Partial<SearchIndex> = {}) =>
      siteSearch(q, { ...index, pages: [STATUS_PLACE, index.pages[1]], notices, ...over })
        .find((g) => g.name === "Go to")
        ?.results.map((r) => [r.label, r.meta, r.href]);
    const status = ["Status", "Page", "/status"];
    expect(go("wifi")).toEqual([["The Wi-Fi is off on Saturday", "Announcement", "/status"], status]);
    expect(go("Internet")).toEqual([["New photos app", "Announcement", "/status"], status]);
    // What it says, where its title doesn't have the word.
    const whys = (q: string) => siteSearch(q, { ...index, notices }).flatMap((g) => g.results).map((r) => r.why).filter(Boolean);
    expect(whys("internet")).toEqual(["Announcement: Ask Sam for the internet address."]);
    expect(whys("wi-fi")).toEqual([]);
    for (const q of ["down", "outage", "not working", "is it down"]) expect(go(q), q).toEqual([status]);
    // By its own name it's before an announcement with the word.
    expect(go("status", { notices: [{ id: "c", title: "Status is moving", body: "" }] })?.[0]).toEqual(status);
    // The start of a word is likelier an app's.
    for (const q of ["dow", "wif", "net"]) expect(go(q, { notices: [] }), q).toBeUndefined();
  });

  // #1256: there was nothing to find until they had one.
  it("finds where a board of your own is made", () => {
    const go = (q: string) => siteSearch(q, { ...index, pages: [...index.pages, DASHBOARD_PLACE] }).find((g) => g.name === "Go to")?.results.find((r) => r.id === "page:your-dashboard")?.href;
    for (const [q, row] of Object.entries({ "my board": "my-board", "My board": "my-board", "start board": "start-board", "your dashboard": "top" })) expect(go(q), q).toBe(`/account?section=dashboard&at=${row}`);
    expect(go("start")).toBeUndefined();
  });

  // #937: none of these found the theme builder.
  it("finds where a member signs in, by what's done there", () => {
    const go = (q: string) => siteSearch(q, { ...index, pages: [...index.pages, SIGN_IN_PLACE] }).find((g) => g.name === "Go to")?.results.find((r) => r.id === "page:your-sign-in")?.href;
    for (const q of ["recovery codes", "password", "change password", "two-factor", "two factor", "two-factor authentication", "authenticator app", "change my password", "backup codes", "sign in", "2fa", "passkeys"]) expect(go(q), q).toBe("/account?section=sign-in");
    expect(go("weather")).toBeUndefined();
  });

  it("finds where a member is signed in", () => {
    const go = (q: string) => siteSearch(q, { ...index, pages: [...index.pages, SESSIONS_PLACE] }).find((g) => g.name === "Go to")?.results.find((r) => r.id === "page:your-sessions")?.href;
    for (const q of ["sessions", "my sessions", "devices", "sign out everywhere", "log out", "lost phone"]) expect(go(q), q).toBe("/account?section=sessions");
    expect(go("weather")).toBeUndefined();
  });

  it("finds your look by what it's called, and by a palette's name", () => {
    const go = (q: string, all = true) =>
      siteSearch(q, { ...index, pages: [...index.pages, lookPlace(all)] })
        .find((g) => g.name === "Go to")
        ?.results.find((r) => r.id === "page:look");
    for (const q of ["theme builder", "Palette", "colors", "colours", "neon night", "Fjord"]) expect(go(q)?.href, q).toBe("/account?section=look&at=theme");
    expect(go("text size")?.href).toBe("/account?section=look&at=text-size");
    expect(go("look")?.href).toBe("/account?section=look&at=top");
    expect(go("fjord")?.why).toBe("Fjord is a palette: edit your theme, then Colors.");
    expect(go("palettes")?.why).toBeUndefined();
    // #1302: an admin's search found these, and nobody else's did.
    for (const q of ["font", "fonts", "density", "text size", "scene"]) expect(go(q)?.id, q).toBe("page:look");
    // With the site's themes alone to pick from, the text's size is still theirs.
    expect(go("text size", false)?.id).toBe("page:look");
    // Nor is there a density to choose there.
    for (const q of ["font", "density"]) expect(go(q, false), q).toBeUndefined();
    // Everyday words, and the start of one, are likelier an app's or the web's.
    for (const q of ["car", "card", "back", "text", "size", "large", "design", "icon", "com"]) expect(go(q), q).toBeUndefined();
    // The start of a palette's name is likelier an app's.
    for (const q of ["fjo", "san", "da", "builder plex"]) expect(go(q), q).toBeUndefined();
    // Where only the site's themes can be picked, there are no palettes.
    expect(go("theme", false)?.label).toBe("Theme");
    expect(go("palette", false)).toBeUndefined();
    expect(go("fjord", false)).toBeUndefined();
  });

  // #1392: "customize", "edit this dashboard" and "layout" offered the web.
  describe("on a board", () => {
    const on = (q: string, edits: boolean, here = "/b/media") =>
      siteSearch(q, { ...index, board: { here, edits }, ...(edits ? { admin: { first: false } } : {}) })
        .flatMap((g) => g.results)
        .filter((r) => r.side);
    it("finds Customize by its name and by what it does", () => {
      for (const q of ["custom", "Customize", "customise", "edit this dashboard", "edit dashboard", "layout", "arrange", "hide an app", "pin"])
        expect(on(q, false), q).toEqual([{ id: "page:customize", kind: "page", label: "Customize", meta: "This board", side: "me", href: "/b/media?customize=1", newTab: false }]);
      // Everyday words, likelier an app's or the web's.
      for (const q of ["card", "app", "in", "hid", "customize plex"]) expect(on(q, false), q).toEqual([]);
    });
    it("finds the layout editor too for an admin who can edit it, first for what's its own", () => {
      expect(on("customize", true).map((r) => [r.label, r.side])).toEqual([
        ["Customize", "me"],
        ["Layout editor", "everyone"],
      ]);
      expect(on("customize", true)[1]).toMatchObject({ meta: "This board", href: "/b/media?edit=1" });
      for (const q of ["edit this dashboard", "layout", "layout editor", "arrange"]) expect(on(q, true).map((r) => r.label), q).toEqual(["Layout editor"]);
    });
    it("comes before an app that only has the word somewhere", () => {
      const apps = [{ id: "a", name: "Wallpapers", subtitle: "Customize your desktop", url: "https://a.example", icon: "", tags: [] }];
      expect(siteSearch("customize", { ...index, apps, board: { here: "/", edits: false } }).map((g) => g.name)).toEqual(["Go to", "Apps", "The web"]);
    });
  });
  it("finds the home board's layout editor off a board, for an admin alone (#1392)", () => {
    const admin = siteSearch("edit this dashboard", { ...index, admin: { first: false } });
    expect(admin[0].results[0]).toMatchObject({ label: "Layout editor", meta: "Home board", href: "/?edit=1" });
    expect(admin[0].results[0].side).toBeUndefined();
    expect(shape("customize")).toEqual([["The web", ["Search DuckDuckGo for “customize”"]]]);
  });
  // On Status, in the admin: a member was offered the web alone.
  it("finds their home board's Customize off a board, before everyone's by its own name (#1392)", () => {
    const off = (q: string, admin?: SearchIndex["admin"]) =>
      siteSearch(q, { ...index, admin, board: { here: "/", edits: admin !== undefined, away: true } })
        .flatMap((g) => g.results)
        .filter((r) => r.kind !== "web")
        .map((r) => [r.label, r.meta, r.href, r.side]);
    const mine = ["Customize", "Your home board", "/?customize=1", undefined];
    const all = ["Layout editor", "Home board", "/?edit=1", undefined];
    for (const q of ["custom", "customise", "edit this dashboard", "layout", "hide an app"]) expect(off(q), q).toEqual([mine]);
    for (const first of [true, false]) {
      expect(off("customize", { first }).slice(0, 2), String(first)).toEqual([mine, all]);
      expect(off("customise", { first })[0], String(first)).toEqual(mine);
      expect(off("layout editor", { first })[0], String(first)).toEqual(all);
    }
  });

  it("turns a bang into where it goes, your own and an app's included", () => {
    expect(shape("!yt cats")).toEqual([["Go to", ["Search YouTube for “cats”"]]]);
    expect(shape("!wiki tides")).toEqual([["Go to", ["Search wiki for “tides”"]]]);
    expect(siteSearch("!jellyfin", index)[0].results[0]).toMatchObject({ label: "Open Jellyfin", href: "https://jelly.example" });
    expect(shape("!nope cats")).toEqual([["Go to", ["No bang “!nope”: search DuckDuckGo instead"]]]);
    expect(siteSearch("!nope cats", index)[0].results[0].href).toBe("https://duckduckgo.com/?q=cats");
  });

  // #706: the web's row was labelled "Enter" while Enter opened the first
  // result above it. Enter runs the highlighted row, which the list marks.
  it("labels no row with a key it may not answer to", () => {
    for (const q of ["plex", "zzz"]) {
      const rows = siteSearch(q, index).flatMap((g) => g.results);
      expect(rows.find((r) => r.kind === "web")?.meta, q).toBeUndefined();
      expect(rows.some((r) => r.meta === "Enter"), q).toBe(false);
    }
  });

  it("leaves the web out when the engine can't be used", () => {
    const off = { ...index, search: { engine: "custom" as const, customUrl: "", bangs: [] } };
    expect(siteSearch("zzz", off)).toEqual([]);
  });
});

describe("siteSearch's actions (#546)", () => {
  const action = (id: string, label: string, meta: string, destructive = false) => ({
    id,
    label,
    meta,
    words: `${label} ${meta} container`.toLowerCase(),
    destructive,
    endpoint: "/api/monitor/action" as const,
    request: { integration: "portainer", service: "portainer" as const, action: "restart" as const, endpoint: 1, container: "a".repeat(12) },
  });
  const ACTIONS = [action("r-plex", "Restart plex", "Portainer · Up 2 hours", true), action("s-plex", "Stop plex", "Portainer · Up 2 hours", true), action("s-nas", "Start nas-backup", "Portainer · Exited")];
  const groups = (q: string) => siteSearch(q, index, ACTIONS).map((g) => [g.name, g.results.map((r) => r.label)]);

  it("lists the actions first for a search that starts with a verb, so Enter runs it", () => {
    expect(groups("restart plex")[0]).toEqual(["Actions", ["Restart plex"]]);
    const [first] = siteSearch("restart plex", index, ACTIONS);
    expect(first.results[0]).toMatchObject({ kind: "action", action: { destructive: true } });
  });

  it("lists them after the places otherwise, every word found in any order", () => {
    // Offered after the web: Enter doesn't run one the search didn't name (#656).
    expect(groups("plex").map(([name]) => name)).toEqual(["Apps", "The web", "Actions"]);
    expect(groups("plex stop")).toContainEqual(["Actions", ["Stop plex"]]);
    expect(groups("nas exited")).toContainEqual(["Actions", ["Start nas-backup"]]);
  });

  it("doesn't put them first for a verb alone, which names no target (#656)", () => {
    // "start" alone would otherwise start the first stopped container on Enter.
    expect(groups("start")[0][0]).not.toBe("Actions");
    expect(groups("start").at(-1)).toEqual(["Actions", expect.arrayContaining(["Start nas-backup"])]);
    expect(groups("start nas")[0]).toEqual(["Actions", ["Start nas-backup"]]);
  });

  it("has none without the actions to search", () => {
    expect(siteSearch("restart plex", index).map((g) => g.name)).not.toContain("Actions");
  });

  // #1138: a container past the first six couldn't be reached, nor known to
  // be there.
  it("says how many more there are past the first few", () => {
    const many = Array.from({ length: 9 }, (_, i) => action(`r${i}`, `Restart immich_${i}`, "Unraid · Up"));
    const [first] = siteSearch("restart immich", index, many);
    expect(first.name).toBe("Actions");
    expect(first.more).toBe(9 - first.results.length);
    expect(siteSearch("restart immich_8", index, many)[0].results.map((r) => r.label)).toEqual(["Restart immich_8"]);
  });
});

// An admin's search finds the admin's pages and settings (#669), in place
// of the sidebar's "Jump to a setting".
describe("siteSearch for an admin", () => {
  const names = (q: string, admin?: SearchIndex["admin"]) =>
    siteSearch(q, { ...index, ...(admin ? { admin } : {}) }).map((g) => g.name);

  it("lists the admin's pages and settings after the places on the site", () => {
    // The Media page's card (#840) is the admin's, after the site's places.
    expect(names("media", { first: false })).toEqual(["Apps", "Go to", "Admin", "The web"]);
    expect(names("time zone", { first: false })).toEqual(["Admin", "The web"]);
    const [admin] = siteSearch("time zone", { ...index, admin: { first: false } });
    expect(admin.results[0]).toMatchObject({
      kind: "setting",
      label: "Default time zone",
      meta: "General",
      href: "/admin/general",
      card: "settings-card-site",
      newTab: false,
    });
  });

  it("lists them first in the admin itself, so Enter goes to the setting", () => {
    expect(names("backup", { first: true })[0]).toBe("Admin");
    const [admin] = siteSearch("backup", { ...index, admin: { first: true } });
    expect(admin.results[0]).toMatchObject({ kind: "setting", label: "Backup", meta: "Admin page", href: "/admin/backup" });
    expect(admin.results[0].card).toBeUndefined();
  });

  it("lists none for anyone else", () => {
    expect(names("time zone")).toEqual(["The web"]);
  });

  // #875: "sonarr" listed Inbound webhooks with nothing to say why.
  // #1256: "status card" found nothing but a search of the web.
  it("finds a kind of card, and leads to its part of the Help", () => {
    const [admin] = siteSearch("status card", { ...index, admin: { first: false } });
    expect(admin.results).toMatchObject([{ label: "Status card", meta: "Help", href: "/help/boards#status-card", newTab: false }]);
    // And by what else a card is called.
    const found = (q: string) => siteSearch(q, { ...index, admin: { first: false } })[0].results.map((r) => r.label);
    for (const [q, card] of [["news card", "RSS feed card"], ["apps card", "Applications card"], ["month card", "Calendar card"]]) expect(found(q), q).toEqual([card]);
    expect(found("uptime card")).toEqual(["Status card", "System stats card"]);
    expect(found("media card").sort()).toEqual(["Added lately card", "Films coming card", "This week’s episodes card"]);
    expect(found("empty board")[0]).toBe("Add a board");
    // After the settings of the same name, and an admin's alone.
    const [status] = siteSearch("status", { ...index, admin: { first: true } });
    expect(status.results.map((r) => r.label).slice(0, 3)).toEqual(["Status page", "Status checks", "Status card"]);
    expect(siteSearch("status card", index).map((g) => g.name)).toEqual(["The web"]);
  });

  it("says why a page was found, when its name doesn't", () => {
    const [admin] = siteSearch("sonarr", { ...index, admin: { first: true } });
    const webhooks = admin.results.find((r) => r.label === "Inbound webhooks");
    expect(webhooks?.why).toMatch(/^Events pushed in by Sonarr/);
    const [byName] = siteSearch("webhooks", { ...index, admin: { first: true } });
    expect(byName.results.find((r) => r.label === "Inbound webhooks")?.why).toBeUndefined();
  });

  // #875: "api key" listed 6 of 28 integrations as if that were all.
  it("says how many more matched than it lists", () => {
    const own = ownTargets({
      integrations: Array.from({ length: 28 }, (_, i) => ({ id: `s${i}`, type: "sonarr" as const, name: `Sonarr ${i}` })),
      channels: [],
    });
    const [admin] = siteSearch("api key", { ...index, admin: { first: true, own } });
    expect(admin.results).toHaveLength(6);
    // The 28 and "Connect a service".
    expect(admin.more).toBe(23);
    const [few] = siteSearch("backup", { ...index, admin: { first: true } });
    expect(few.more).toBeUndefined();
  });
});
