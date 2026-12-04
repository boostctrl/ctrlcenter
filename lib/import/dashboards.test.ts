import { describe, it, expect } from "vitest";
import { iconIndexOf } from "../discovery";
import { readImport, type Existing } from "./read";

// Importing Dashy, Homer, Heimdall and a browser's bookmarks (#544).
const icons = iconIndexOf({ plex: {}, sonarr: {}, jellyfin: {}, github: {}, proxmox: {}, "home-assistant": {} });
const nothing: Existing = { apps: [], bookmarks: [], integrations: [], channels: [] };
const read = (name: string, text: string) => readImport([{ name, text }], { icons }, nothing);

const DASHY = `
pageInfo:
  title: Home Lab
appConfig:
  statusCheck: true
sections:
  - name: Media
    icon: fas fa-film
    items:
      - title: Plex
        description: Movies
        icon: hl-plex
        url: https://plex.lan
      - title: Sonarr
        icon: fas fa-tv
        url: https://sonarr.lan
        statusCheckUrl: http://sonarr:8989/ping
        statusCheckAcceptCodes: "401"
      - title: Jellyfin
        icon: https://example.com/jellyfin.svg
        url: https://jellyfin.lan
        statusCheck: false
    widgets:
      - type: clock
  - name: Tools
    items:
      - title: Notes
        url: javascript:void(0)
pages:
  - name: Work
    path: work.yml
`;

const HOMER = `
title: Dashboard
links:
  - name: Github
    icon: fab fa-github
    url: https://github.com
services:
  - name: Media
    items:
      - name: Sonarr
        logo: assets/tools/sonarr.png
        subtitle: TV
        url: https://sonarr.lan
        type: Sonarr
        apikey: abc
      - name: Proxmox
        logo: assets/tools/proxmox.png
        url: https://pve.lan:8006
        type: Ping
        successCodes: [200, 401]
      - name: Gitea
        url: https://git.lan
        type: Gitea
  - items:
      - name: Downloads
        url: http://10.0.0.5:8080
        type: qBittorrent
`;

const HEIMDALL = JSON.stringify([
  { title: "Home Assistant", colour: "#0a0", url: "https://ha.lan", description: "<b>House</b>", appid: "x", appdescription: "", pinned: 1, pinned_order: 0, tags: ["Home"] },
  { title: "Router", colour: "#000", url: "http://192.168.1.1", description: "", appid: null, appdescription: null },
]);

const BOOKMARKS = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3 ADD_DATE="1" PERSONAL_TOOLBAR_FOLDER="true">Bookmarks bar</H3>
    <DL><p>
        <DT><A HREF="https://github.com/" ADD_DATE="1" ICON="data:image/png;base64,AAAA">GitHub</A>
        <DT><H3>Dev &amp; Ops</H3>
        <DL><p>
            <DT><A HREF="https://grafana.lan/d/abc?x=1&amp;y=2">Grafana &#8211; Home</A>
            <DT><A HREF="javascript:alert(1)">A bookmarklet</A>
        </DL><p>
        <DT><A HREF="https://news.ycombinator.com/">HN</A>
    </DL><p>
    <DT><A HREF="https://example.com/">Loose</A>
</DL><p>`;

describe("Dashy (#544)", () => {
  it("makes apps of its sections' items, checked as Dashy checked them", () => {
    const p = read("conf.yml", DASHY);
    expect(p.files[0]).toEqual({ name: "conf.yml", as: "Dashy" });
    expect(p.apps).toEqual([
      expect.objectContaining({ name: "Plex", subtitle: "Movies", icon: "plex", group: "Media", check: { monitor: true, checkType: "http" } }),
      expect.objectContaining({
        name: "Sonarr",
        icon: "sonarr",
        check: { monitor: true, checkType: "http", expectStatus: "200-399, 401" },
        note: "Dashy checked http://sonarr:8989/ping; CtrlCenter checks its address.",
      }),
      expect.objectContaining({ name: "Jellyfin", icon: "https://example.com/jellyfin.svg", check: { monitor: false, checkType: "http" } }),
    ]);
    expect(p.skipped.map((s) => s.what)).toEqual(["Media's widgets", "Notes", "Its other pages"]);
  });
});

describe("Homer (#544)", () => {
  // Homer's Plex card keeps its token as `token` (#664).
  it("makes a Plex integration of its Plex card", () => {
    const p = read("config.yml", `
services:
  - name: Media
    items:
      - name: Plex
        url: http://plex.lan:32400
        type: Plex
        token: plex-token
`);
    expect(p.integrations).toEqual([expect.objectContaining({ type: "plex", url: "http://plex.lan:32400", apiKey: "plex-token" })]);
    expect(p.skipped).toEqual([]);
  });

  it("makes apps of its items, bookmarks of its links, and integrations of its cards", () => {
    const p = read("config.yml", HOMER);
    expect(p.files[0].as).toBe("Homer");
    expect(p.apps.map((a) => [a.name, a.icon, a.group, a.check.monitor])).toEqual([
      ["Sonarr", "sonarr", "Media", false],
      ["Proxmox", "proxmox", "Media", true],
      ["Gitea", "", "Media", false],
      ["Downloads", "", "", false],
    ]);
    // Homer's Ping asks from the browser, which follows redirects (#657).
    expect(p.apps[1].check).toEqual({ monitor: true, checkType: "http", expectStatus: "200, 401, 300-399" });
    expect(p.bookmarks).toEqual([expect.objectContaining({ name: "Github", url: "https://github.com", icon: "github", group: "Links" })]);
    expect(p.integrations).toEqual([
      expect.objectContaining({ type: "sonarr", name: "", url: "https://sonarr.lan", apiKey: "abc" }),
      expect.objectContaining({ type: "qbittorrent", name: "Downloads", url: "http://10.0.0.5:8080", note: "Add its sign-in: Homer's card had none." }),
    ]);
    expect(p.skipped).toEqual([{ what: "Gitea's Gitea card", why: "CtrlCenter has no integration for it." }]);
  });
});

describe("Heimdall (#544)", () => {
  it("makes apps of its export's tiles, grouped by their first tag", () => {
    const p = read("HeimdallExport.json", HEIMDALL);
    expect(p.files[0].as).toBe("Heimdall");
    expect(p.apps).toEqual([
      expect.objectContaining({ name: "Home Assistant", subtitle: "House", icon: "home-assistant", group: "Home", url: "https://ha.lan" }),
      expect.objectContaining({ name: "Router", group: "", url: "http://192.168.1.1" }),
    ]);
  });
});

describe("a browser's bookmarks (#544)", () => {
  it("brings each web link in under its folder, and counts what isn't one", () => {
    const p = read("bookmarks.html", BOOKMARKS);
    expect(p.files[0].as).toBe("Browser bookmarks");
    expect(p.bookmarks.map((b) => [b.name, b.url, b.group, b.icon])).toEqual([
      ["GitHub", "https://github.com", "Bookmarks bar", "github"],
      ["Grafana – Home", "https://grafana.lan/d/abc?x=1&y=2", "Dev & Ops", ""],
      ["HN", "https://news.ycombinator.com", "Bookmarks bar", ""],
      ["Loose", "https://example.com", "Bookmarks", ""],
    ]);
    expect(p.skipped).toEqual([{ what: "1 link", why: "Not web addresses: a bookmarklet, a browser page or a file." }]);
  });
});
