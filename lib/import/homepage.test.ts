import { describe, it, expect } from "vitest";
import { iconIndexOf } from "../discovery";
import { readImport, type Existing } from "./read";

// Importing Homepage's files (#544), as a homelab's would read.
const SERVICES = `
- Media:
    - Plex:
        icon: plex.png
        href: https://plex.home.lan
        description: Movies and shows
        siteMonitor: https://plex.home.lan
        widget:
          type: plex
          url: http://plex:32400
          key: plexkey
        widgets:
          - type: immich
            url: http://immich:2283
    - Sonarr:
        icon: sh-sonarr
        href: https://sonarr.home.lan
        siteMonitor: http://sonarr:8989
        widget:
          type: sonarr
          url: http://sonarr:8989
          key: "{{HOMEPAGE_VAR_SONARR_KEY}}"
    - Downloads:
        - qBittorrent:
            href: http://10.0.0.5:8080
            ping: 10.0.0.5
            widget:
              type: qbittorrent
              url: http://10.0.0.5:8080
              username: admin
              password: secret
- Infra:
    - NAS:
        icon: mdi-nas
        href: https://nas.lan
        widget:
          type: truenas
          url: https://nas.lan
          username: root
          password: pw
    - Docker stats:
        widget:
          type: portainer
          url: https://portainer.lan:9443
          env: 2
          key: ptr_abc
    - Grafana:
        href: "{{HOMEPAGE_VAR_GRAFANA_URL}}"
`;

const BOOKMARKS = `
- Developer:
    - Github:
        - abbr: GH
          href: https://github.com/
          icon: github.png
- Social:
    - Reddit:
        - abbr: RE
          href: https://reddit.com/
`;

const WIDGETS = `
- resources:
    cpu: true
- search:
    provider: duckduckgo
- openmeteo:
    latitude: 51.5
    longitude: -0.12
`;

const icons = iconIndexOf({ plex: {}, sonarr: {}, qbittorrent: {}, github: {}, truenas: {} });
const nothing: Existing = { apps: [], bookmarks: [], integrations: [], channels: [] };
const read = (files: { name: string; text: string }[], have = nothing) => readImport(files, { icons }, have);

describe("Homepage's files (#544)", () => {
  it("recognises each file by its shape", () => {
    const p = read([
      { name: "services.yaml", text: SERVICES },
      { name: "bookmarks.yaml", text: BOOKMARKS },
      { name: "widgets.yaml", text: WIDGETS },
      { name: "notes.txt", text: "just: some\nyaml: here" },
    ]);
    expect(p.files).toEqual([
      { name: "services.yaml", as: "Homepage services" },
      { name: "bookmarks.yaml", as: "Homepage bookmarks" },
      { name: "widgets.yaml", as: "Homepage widgets" },
      { name: "notes.txt", as: null, error: "It isn't a file CtrlCenter can import." },
    ]);
  });

  it("makes apps of the services, with Homepage's checks", () => {
    const { apps } = read([{ name: "services.yaml", text: SERVICES }]);
    expect(apps).toEqual([
      {
        ref: "app:0",
        name: "Plex",
        subtitle: "Movies and shows",
        url: "https://plex.home.lan",
        icon: "plex",
        group: "Media",
        check: { monitor: true, checkType: "http" },
      },
      {
        ref: "app:1",
        name: "Sonarr",
        subtitle: "",
        url: "https://sonarr.home.lan",
        icon: "sonarr",
        group: "Media",
        check: { monitor: true, checkType: "http" },
        note: "Homepage checked http://sonarr:8989; CtrlCenter checks its address.",
      },
      // A group inside a group is named for itself.
      expect.objectContaining({ name: "qBittorrent", group: "Downloads", icon: "qbittorrent", check: { monitor: true, checkType: "icmp" } }),
      // No check in Homepage, none here; an icon the set lacks, guessed.
      expect.objectContaining({ name: "NAS", group: "Infra", icon: "", check: { monitor: false, checkType: "http" } }),
    ]);
  });

  it("makes integrations of the widgets CtrlCenter has one for, keeping their keys", () => {
    const { integrations, skipped } = read([{ name: "services.yaml", text: SERVICES }]);
    expect(integrations).toEqual([
      // Plex's own widget, with its token (#664).
      expect.objectContaining({ type: "plex", name: "", url: "http://plex:32400", apiKey: "plexkey" }),
      expect.objectContaining({
        type: "sonarr",
        name: "",
        url: "http://sonarr:8989",
        apiKey: "${HOMEPAGE_VAR_SONARR_KEY}",
        note: "Set HOMEPAGE_VAR_SONARR_KEY for CtrlCenter too: it's read the same way.",
      }),
      expect.objectContaining({ type: "qbittorrent", url: "http://10.0.0.5:8080", username: "admin", password: "secret", apiKey: "" }),
      expect.objectContaining({
        type: "portainer",
        name: "Docker stats",
        apiKey: "ptr_abc",
        note: "Homepage read one environment; CtrlCenter reads them all.",
      }),
    ]);
    expect(skipped).toEqual([
      { what: "Plex's immich widget", why: "CtrlCenter has no integration for it." },
      { what: "NAS's TrueNAS widget", why: "It signs in with a username and password; CtrlCenter signs in to TrueNAS with an API key." },
      { what: "Grafana", why: "Its address is a Homepage variable, which CtrlCenter can't read in an address." },
    ]);
  });

  it("makes bookmarks of the bookmarks, and says why the information widgets stay", () => {
    const p = read([
      { name: "bookmarks.yaml", text: BOOKMARKS },
      { name: "widgets.yaml", text: WIDGETS },
    ]);
    expect(p.bookmarks).toEqual([
      { ref: "bookmark:0", name: "Github", url: "https://github.com", icon: "github", group: "Developer" },
      { ref: "bookmark:1", name: "Reddit", url: "https://reddit.com", icon: "", group: "Social" },
    ]);
    expect(p.skipped.map((s) => s.what)).toEqual(["The resources widget", "The search widget", "The openmeteo widget"]);
    expect(p.skipped[1].why).toMatch(/site bar/);
  });

  it("marks what's here already, so it starts unpicked", () => {
    const p = read([{ name: "services.yaml", text: SERVICES }], {
      ...nothing,
      apps: [{ name: "plex", url: "https://elsewhere.lan" }],
      integrations: [{ type: "sonarr", url: "http://SONARR:8989/" }],
    });
    expect(p.apps.find((a) => a.name === "Plex")?.exists).toBe(true);
    expect(p.apps.find((a) => a.name === "Sonarr")?.exists).toBeUndefined();
    expect(p.integrations.find((i) => i.type === "sonarr")?.exists).toBe(true);
  });

  // A file reference names a variable holding the file's path, whose
  // contents Homepage reads: as ${...} CtrlCenter would read the path (#657).
  it("leaves a secret Homepage read from a file blank, saying to paste it in", () => {
    const yaml = `
- Media:
    - Radarr:
        href: https://radarr.lan
        widget:
          type: radarr
          url: http://radarr:7878
          key: "{{HOMEPAGE_FILE_RADARR_KEY}}"
    - Downloads:
        href: https://qb.lan
        widget:
          type: qbittorrent
          url: http://qb:8080
          username: admin
          password: "{{HOMEPAGE_FILE_QB_PASS}}"
`;
    const { integrations } = read([{ name: "services.yaml", text: yaml }]);
    expect(integrations).toEqual([
      expect.objectContaining({
        type: "radarr",
        apiKey: "",
        note: "Homepage read a secret from the file HOMEPAGE_FILE_RADARR_KEY names: paste it in here.",
      }),
      expect.objectContaining({
        type: "qbittorrent",
        username: "admin",
        password: "",
        note: "Homepage read a secret from the file HOMEPAGE_FILE_QB_PASS names: paste it in here.",
      }),
    ]);
  });

  it("says when a file can't be read at all", () => {
    expect(read([{ name: "x.yaml", text: "a: [unclosed" }]).files[0]).toEqual({
      name: "x.yaml",
      as: null,
      error: "It isn't JSON, YAML or a bookmark file.",
    });
  });
});
