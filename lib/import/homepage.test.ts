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
        check: { monitor: true, checkType: "http", checkUrl: "http://sonarr:8989" },
        note: "CtrlCenter has to reach the address it's checked at, as Homepage did.",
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
      // A lighter integration (#755), from the service's second widget.
      expect.objectContaining({ type: "immich", name: "Plex", url: "http://immich:2283", apiKey: "", note: "Add its key." }),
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
      { what: "NAS's TrueNAS widget", why: "It signs in with a username and password; CtrlCenter signs in to TrueNAS with an API key." },
      { what: "Grafana", why: "Its address is a Homepage variable, which CtrlCenter can't read in an address." },
    ]);
  });

  // #1133: Homepage's Unraid widget reads the same API, with the same key.
  it("brings in an Unraid widget with its key", () => {
    const text = `
- Storage:
    - Tower:
        href: http://tower.lan
        widget:
          type: unraid
          url: http://tower.lan
          key: unraid-api-key
          pool1: cache
`;
    expect(read([{ name: "services.yaml", text }]).integrations).toEqual([
      expect.objectContaining({
        type: "unraid",
        name: "Tower",
        url: "http://tower.lan",
        apiKey: "unraid-api-key",
        note: "Homepage showed the pools it named; CtrlCenter shows every disk and pool.",
      }),
    ]);
  });

  // #651: Homepage's Proxmox widget signs in with the token's ID as the
  // username and its secret as the password.
  it("brings in a Proxmox widget with its token's ID and secret", () => {
    const text = `
- Lab:
    - Proxmox:
        href: https://pve.lan:8006
        widget:
          type: proxmox
          url: https://pve.lan:8006
          username: api@pam!homepage
          password: "{{HOMEPAGE_VAR_PVE_SECRET}}"
          node: pve-1
`;
    expect(read([{ name: "services.yaml", text }]).integrations).toEqual([
      expect.objectContaining({
        type: "proxmox",
        name: "Proxmox",
        url: "https://pve.lan:8006",
        username: "api@pam!homepage",
        apiKey: "${HOMEPAGE_VAR_PVE_SECRET}",
        // Its certificate's switch comes in off, and says so (#651's try-out).
        note: "Set HOMEPAGE_VAR_PVE_SECRET for CtrlCenter too: it's read the same way. Homepage showed one node; CtrlCenter shows every node. It comes in with Allow self-signed certificate off: turn that on in its settings if Proxmox VE uses the certificate it made itself.",
      }),
    ]);
    const bare = text.replace(/ {10}username: .*\n/, "");
    expect(read([{ name: "services.yaml", text: bare }]).integrations[0].note).toMatch(/Add its token ID\./);
  });

  // #651: Homepage's Home Assistant widget reads the same API, with the
  // same long-lived token.
  // #1138: a second widget at the same address was gone from the preview
  // without a word.
  it("brings two widgets at one address in as one integration, and says so", () => {
    const widget = (service: string, key: string, user = "root@pam!hp") => [
      `    - ${service}:`,
      `        href: https://${service.toLowerCase().replace(" ", "")}.lan`,
      "        widget:",
      "          type: proxmox",
      "          url: http://10.0.0.2:8006",
      `          username: ${user}`,
      `          password: ${key}`,
    ];
    const notes = (...widgets: string[][]) => {
      const text = ["- Servers:", ...widgets.flat(), ""].join("\n");
      const { integrations } = readImport([{ name: "services.yaml", text }], { icons }, nothing);
      expect(integrations).toHaveLength(1);
      return integrations[0].note;
    };
    expect(notes(widget("PVE 1", "k"), widget("PVE 2", "k"), widget("PVE 3", "k"))).toBe(
      "PVE 2's widget reads this address too, so this covers it. PVE 3's widget reads this address too, so this covers it."
    );
    // A key of its own is left behind, so it says that.
    expect(notes(widget("PVE 1", "k"), widget("PVE 2", "other"))).toBe("PVE 2's widget reads this address too, with another key, which isn't brought in.");
    // One service listed twice needs no word.
    expect(notes(widget("PVE 1", "k"), widget("PVE 1", "k"))).toBeUndefined();
  });

  it("brings in a Home Assistant widget with its token", () => {
    const text = `
- Home:
    - Home Assistant:
        href: http://ha.lan:8123
        widget:
          type: homeassistant
          url: http://ha.lan:8123
          key: ha-token
    - House:
        widget:
          type: homeassistant
          url: http://house.lan:8123
          key: other-token
          custom:
            - state: sensor.total_power
`;
    expect(read([{ name: "services.yaml", text }]).integrations).toEqual([
      expect.objectContaining({ type: "homeassistant", name: "", url: "http://ha.lan:8123", apiKey: "ha-token" }),
      expect.objectContaining({
        type: "homeassistant",
        name: "House",
        url: "http://house.lan:8123",
        apiKey: "other-token",
        note: "Homepage showed the states it was told to; CtrlCenter shows Home Assistant's repairs, notifications and entities.",
      }),
    ]);
    expect(read([{ name: "services.yaml", text }]).integrations[0].note).toBeUndefined();
  });

  it("brings in the lighter integrations' widgets in their own terms (#755)", () => {
    const text = `
- Lab:
    - Kuma:
        widget: { type: uptimekuma, url: "http://kuma:3001", slug: home }
    - Torrents:
        widget: { type: deluge, url: "http://deluge:8112", password: webpw }
    - Host:
        widget: { type: glances, url: "http://glances:61208", metric: cpu }
    - Drives:
        widget: { type: scrutiny, url: "http://scrutiny:8080" }
    - DNS:
        widget: { type: pihole, url: "http://pihole", key: apppw }
`;
    const { integrations } = read([{ name: "services.yaml", text }]);
    expect(integrations).toEqual([
      expect.objectContaining({ type: "uptimekuma", url: "http://kuma:3001/status/home" }),
      expect.objectContaining({ type: "deluge", apiKey: "webpw" }),
      expect.objectContaining({ type: "glances", url: "http://glances:61208", username: "" }),
      expect.objectContaining({ type: "scrutiny", url: "http://scrutiny:8080" }),
      expect.objectContaining({ type: "pihole", apiKey: "apppw" }),
    ]);
    // Neither Glances nor Scrutiny need a sign-in, so nothing asks for one.
    expect(integrations.filter((i) => "note" in i)).toEqual([]);
  });

  it("brings in #1131's services, asking for a key where Homepage signed in another way", () => {
    const text = `
- Lab:
    - Usenet:
        widget: { type: sabnzbd, url: "http://sab:8080", key: sabkey }
    - Usenet too:
        widget: { type: nzbget, url: "http://nzbget:6789", username: nzb, password: getpw }
    - Comics:
        widget: { type: komga, url: "http://komga:25600", username: me@example.com, password: komgapw }
    - Pages:
        widget: { type: changedetectionio, url: "http://cd:5000", key: cdkey }
    - DNS:
        widget: { type: technitium, url: "http://dns:5380", key: dnstoken }
    - Host:
        widget: { type: netdata, url: "http://netdata:19999" }
`;
    const { integrations } = read([{ name: "services.yaml", text }]);
    expect(integrations).toEqual([
      expect.objectContaining({ type: "sabnzbd", apiKey: "sabkey" }),
      expect.objectContaining({ type: "nzbget", username: "nzb", password: "getpw" }),
      // Homepage's Komga widget signs in with a password; CtrlCenter's takes an API key.
      expect.objectContaining({ type: "komga", apiKey: "", note: "Add its API key, as CtrlCenter takes one where Homepage signed in with a username and password: Komga → your account → API Keys (Komga 1.20 or later)." }),
      expect.objectContaining({ type: "changedetection", apiKey: "cdkey" }),
      expect.objectContaining({ type: "technitium", apiKey: "dnstoken" }),
      expect.objectContaining({ type: "netdata", url: "http://netdata:19999" }),
    ]);
  });

  it("brings in Traefik and Caddy, saying it reads their metrics where Homepage read their APIs", () => {
    const text = `
- Lab:
    - Proxy:
        widget: { type: traefik, url: "http://traefik:8080", username: admin, password: tpw }
    - Web:
        widget: { type: caddy, url: "http://caddy:2019" }
`;
    const { integrations } = read([{ name: "services.yaml", text }]);
    expect(integrations).toEqual([
      expect.objectContaining({ type: "traefik", url: "http://traefik:8080", username: "admin", password: "tpw", note: expect.stringMatching(/metrics\.prometheus/) }),
      expect.objectContaining({ type: "caddy", url: "http://caddy:2019", username: "", note: expect.stringMatching(/admin endpoint, best kept off the network/) }),
    ]);
  });

  it("brings in #1116's services, asking for the sign-in CtrlCenter takes where Homepage's was another", () => {
    const text = `
- Lab:
    - Cloud:
        widget: { type: nextcloud, url: "http://cloud:8080", username: admin, password: apppw }
    - Cloud by token:
        widget: { type: nextcloud, url: "http://cloud2:8080", key: nctoken }
    - Films:
        widget: { type: emby, url: "http://emby:8096", key: embykey }
    - Metrics:
        widget: { type: prometheus, url: "http://prom:9090" }
    - Graphs:
        widget: { type: grafana, url: "http://grafana:3000", username: admin, password: grafanapw }
    - Cron:
        widget: { type: healthchecks, url: "http://hc:8000", key: hckey, uuid: 0a1b2c3d }
    - Uptime:
        widget: { type: gatus, url: "http://gatus:8080" }
    - Books:
        widget: { type: kavita, url: "http://kavita:5000", username: admin, password: kavitapw }
    - Comics:
        widget: { type: kavita, url: "http://comics:5000", key: kavitakey }
    - Releases:
        widget: { type: autobrr, url: "http://autobrr:7474", key: brrkey }
`;
    const { integrations } = read([{ name: "services.yaml", text }]);
    expect(integrations).toEqual([
      expect.objectContaining({ type: "nextcloud", username: "admin", password: "apppw", apiKey: "" }),
      // Homepage's token is serverinfo's own; CtrlCenter signs in as an admin.
      expect.objectContaining({ type: "nextcloud", username: "", apiKey: "", note: "Add its sign-in: an admin's username and an app password." }),
      expect.objectContaining({ type: "emby", apiKey: "embykey" }),
      expect.objectContaining({ type: "prometheus", url: "http://prom:9090" }),
      // Homepage's Grafana widget signs in as an admin; CtrlCenter takes a service account's token.
      expect.objectContaining({ type: "grafana", username: "", password: "", apiKey: "", note: expect.stringMatching(/^Add its service account token, as CtrlCenter takes one where Homepage signed in with a username and password: Grafana → /) }),
      expect.objectContaining({ type: "healthchecks", apiKey: "hckey", note: "Homepage showed one check; CtrlCenter shows every check in its project." }),
      expect.objectContaining({ type: "gatus", url: "http://gatus:8080", note: "Homepage's widget sent no sign-in: add one if this Gatus asks for it." }),
      // Homepage's Kavita widget may sign in with a password; CtrlCenter takes an Auth Key.
      expect.objectContaining({ type: "kavita", username: "", password: "", apiKey: "", note: "Add its auth key, as CtrlCenter takes one where Homepage signed in with a username and password: Kavita → Settings → Auth Keys / OPDS → New (Kavita 0.9 or later), signed in as an admin." }),
      expect.objectContaining({ type: "kavita", apiKey: "kavitakey" }),
      expect.objectContaining({
        type: "autobrr",
        apiKey: "brrkey",
        note: "Its key needs Read-only access to Application config, Releases, Filters and IRC: autobrr → Settings → API keys → Edit key.",
      }),
    ]);
    expect(integrations[0]).not.toHaveProperty("note");
  });

  it("brings in Mealie, saying when Homepage's widget read Mealie 1, which CtrlCenter doesn't (#1116)", () => {
    const text = `
- Kitchen:
    - Recipes:
        widget: { type: mealie, url: "http://mealie:9925", key: mealietoken, version: 2 }
    - Old recipes:
        widget: { type: mealie, url: "http://old-mealie:9925", key: oldtoken }
    - Older recipes:
        widget: { type: mealie, url: "http://older-mealie:9925", version: 1 }
`;
    const { integrations } = read([{ name: "services.yaml", text }]);
    const mealie1 = "Homepage's widget read Mealie 1; CtrlCenter reads Mealie 2 or later.";
    expect(integrations).toEqual([
      expect.objectContaining({ type: "mealie", name: "Recipes", url: "http://mealie:9925", apiKey: "mealietoken" }),
      // Homepage's widget reads Mealie 1 when it's given no version.
      expect.objectContaining({ type: "mealie", url: "http://old-mealie:9925", apiKey: "oldtoken", note: mealie1 }),
      expect.objectContaining({ type: "mealie", url: "http://older-mealie:9925", apiKey: "", note: `Add its key. ${mealie1}` }),
    ]);
    expect(integrations[0]).not.toHaveProperty("note");
  });

  it("brings in Gotify, What's Up Docker and #1419's, asking for what Homepage's widget didn't have", () => {
    const text = `
- Home:
    - Messages:
        widget: { type: gotify, url: "http://gotify:8070", key: gotifytoken }
    - Updates:
        widget: { type: whatsupdocker, url: "http://wud:3000", username: admin, password: wudpw }
    - Updates by token:
        widget: { type: whatsupdocker, url: "http://wud2:3000", key: wudtoken }
    - Updates for anyone:
        widget: { type: whatsupdocker, url: "http://wud3:3000" }
    - Papers:
        widget: { type: paperlessngx, url: "http://paperless:8000", key: papertoken }
    - Papers by password:
        widget: { type: paperlessngx, url: "http://paperless2:8000", username: admin, password: paperpw }
    - News:
        widget: { type: freshrss, url: "http://freshrss:8080", username: alex, password: apipw }
    - Music:
        widget: { type: navidrome, url: "http://navidrome:4533", user: alex, token: abcdef, salt: grains }
    - Rack UPS:
        widget: { type: peanut, url: "http://peanut:8080", key: rack }
    - Office UPS:
        widget: { type: peanut, url: "http://peanut:8080", key: office }
`;
    const { integrations, skipped } = read([{ name: "services.yaml", text }]);
    expect(skipped).toEqual([]);
    expect(integrations).toEqual([
      expect.objectContaining({ type: "gotify", apiKey: "gotifytoken" }),
      expect.objectContaining({ type: "wud", username: "admin", password: "wudpw" }),
      expect.objectContaining({ type: "wud", username: "", apiKey: "", note: "Add its username and password: Homepage signed in with a token." }),
      expect.objectContaining({ type: "wud", url: "http://wud3:3000", username: "" }),
      expect.objectContaining({ type: "paperless", apiKey: "papertoken" }),
      // Its password isn't kept: CtrlCenter takes a token, and says why and
      // where one is made ("Add its key.", of one that worked in Homepage).
      expect.objectContaining({
        type: "paperless",
        username: "",
        password: "",
        apiKey: "",
        note: "Add its API token, as CtrlCenter takes one where Homepage signed in with a username and password: Paperless-ngx → your name → My Profile → API Auth Token.",
      }),
      expect.objectContaining({ type: "freshrss", username: "alex", password: "apipw" }),
      expect.objectContaining({ type: "navidrome", username: "alex", password: "", apiKey: "", note: "Add its password: Homepage had a token made from it." }),
      // Two UPSes of one PeaNUT are one integration, which reads both.
      expect.objectContaining({ type: "peanut", name: "Rack UPS", username: "", apiKey: "", note: expect.stringMatching(/^Homepage showed one UPS; CtrlCenter reads them all\./) }),
    ]);
    for (const i of [0, 1, 3, 4, 6]) expect(integrations[i]).not.toHaveProperty("note");
    // What's left to add is told apart, to be said again once they're in: not
    // what only tells how it's read here.
    expect(integrations.map((i) => i.todo === undefined ? null : i.todo === i.note)).toEqual([null, null, true, null, null, true, null, true, null]);
    expect(JSON.stringify(integrations)).not.toMatch(/wudtoken|paperpw|abcdef|grains/);
  });

  it("skips an Uptime Kuma widget that names no status page, or names it by a variable", () => {
    const text = `
- Lab:
    - Kuma:
        widget: { type: uptimekuma, url: "http://kuma:3001" }
    - Kuma2:
        widget: { type: uptimekuma, url: "http://kuma2:3001", slug: "{{HOMEPAGE_VAR_SLUG}}" }
`;
    const { integrations, skipped } = read([{ name: "services.yaml", text }]);
    expect(integrations).toEqual([]);
    expect(skipped).toEqual([
      { what: "Kuma's Uptime Kuma widget", why: "It names no status page. Use a status page's address, …/status/<name>." },
      { what: "Kuma2's Uptime Kuma widget", why: "Its address is a Homepage variable, which CtrlCenter can't read in an address." },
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
      apps: [{ id: "plex", name: "plex", url: "https://elsewhere.lan" }],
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

  // #900: a broken line said "not JSON, YAML or a bookmark file", though
  // it was YAML.
  it("says which line of a YAML file can't be read", () => {
    expect(read([{ name: "x.yaml", text: "a: [unclosed" }]).files[0]).toEqual({
      name: "x.yaml",
      as: null,
      error: "It's YAML, but line 1 can't be read: unexpected end of the stream within a flow collection.",
    });
    const broken = "\n- Media:\n    - Plex:\n        href: http://plex.lan\n        description: Movies: and shows\n    - Sonarr:\n        href: http://sonarr.lan\n";
    expect(read([{ name: "services.yaml", text: broken }]).files[0].error).toBe(
      "It's YAML, but line 5 can't be read: bad indentation of a mapping entry."
    );
  });

  // #900: an empty group refused the whole file.
  it("skips a group with nothing in it, and brings the rest", () => {
    const yaml = "- Empty group:\n- Media:\n    - Plex:\n        href: http://plex.lan\n    - Nothing here:\n";
    const p = read([{ name: "services.yaml", text: yaml }]);
    expect(p.files).toEqual([{ name: "services.yaml", as: "Homepage services" }]);
    expect(p.apps.map((a) => [a.name, a.group])).toEqual([["Plex", "Media"]]);
  });

  // #1073: a file of empty groups read as widgets ("The Media widget").
  it("says a file of empty groups has nothing to bring in, and still knows an information widget", () => {
    const p = read([{ name: "services.yaml", text: "- Media:\n- Infra: []\n" }]);
    expect(p.files).toEqual([{ name: "services.yaml", as: "Homepage services", notes: ["There's nothing in it to bring in."] }]);
    expect(p.skipped).toEqual([]);
    const w = read([{ name: "widgets.yaml", text: "- datetime:\n- logo:\n" }]);
    expect(w.files).toEqual([{ name: "widgets.yaml", as: "Homepage widgets" }]);
    expect(w.skipped.map((s) => s.what)).toEqual(["The datetime widget", "The logo widget"]);
  });

  // #900: the inner group came in ahead of its parent.
  it("brings nested groups in the file's order, the outer first", () => {
    const yaml = `
- Nested:
    - Inner group:
        - Sonarr:
            href: http://sonarr.lan
    - Plex:
        href: http://plex.lan
- Last:
    - Radarr:
        href: http://radarr.lan
    - Second inner:
        - Lidarr:
            href: http://lidarr.lan
`;
    const p = read([{ name: "services.yaml", text: yaml }]);
    expect(p.apps.map((a) => [a.name, a.group])).toEqual([
      ["Plex", "Nested"],
      ["Sonarr", "Inner group"],
      ["Radarr", "Last"],
      ["Lidarr", "Second inner"],
    ]);
    expect(p.layoutGroups).toEqual(["Nested", "Inner group", "Last", "Second inner"]);
  });

  // #900: a long group name was cut mid-phrase, an open bracket kept, and
  // nothing said.
  it("cuts a long group's name at a word, and says so", () => {
    const yaml = `
- Things we run in the basement rack behind the water heater (garage, left side):
    - Plex:
        href: http://plex.lan
    - A group inside with a name well past what CtrlCenter keeps for one:
        - Sonarr:
            href: http://sonarr.lan
`;
    const p = read([{ name: "services.yaml", text: yaml }]);
    expect(p.apps.map((a) => a.group)).toEqual([
      "Things we run in the basement rack behind the water heater…",
      "A group inside with a name well past what CtrlCenter keeps…",
    ]);
    expect(p.files[0].notes).toEqual([
      "A group's name is 60 characters at most, so 2 are cut short: “Things we run in the basement rack behind the water heater…”, “A group inside with a name well past what CtrlCenter keeps…”.",
    ]);
  });
});

// #750: docker.yaml's hosts become Docker integrations.
describe("Homepage's docker.yaml (#750)", () => {
  const DOCKER = `
my-docker:
  host: dockerproxy
  port: 2375
nas:
  host: 192.168.1.20
  port: "2375"
local:
  socket: /var/run/docker.sock
secret:
  host: "{{HOMEPAGE_VAR_DOCKER_HOST}}"
  port: 2375
`;

  it("makes a Docker integration of each host and port, and says why a socket stays behind", () => {
    const p = read([{ name: "docker.yaml", text: DOCKER }]);
    expect(p.files.map((f) => f.as)).toEqual(["Homepage Docker hosts"]);
    expect(p.integrations.map((i) => [i.type, i.name, i.url])).toEqual([
      ["docker", "my-docker", "http://dockerproxy:2375"],
      ["docker", "nas", "http://192.168.1.20:2375"],
    ]);
    expect(p.skipped.map((s) => s.what)).toEqual(["The Docker host local", "The Docker host secret"]);
    expect(p.skipped[0].why).toContain("socket proxy");
    // With the way to connect one by hand (#914).
    expect(p.skipped.map((s) => s.page)).toEqual(["integrations", "integrations"]);
    // What every host needs is said once, under the file, and not that
    // Homepage read it through a socket proxy (#914).
    expect(p.integrations.map((i) => i.note)).toEqual([undefined, undefined]);
    expect(p.files[0].notes).toEqual([
      "Each host is read where Homepage read it, at its host and port: Docker's own API there, or a socket proxy that allows CONTAINERS=1.",
    ]);
  });

  // #914: one without a port refused the whole file.
  it("leaves a host without a port behind, saying why, and brings the rest", () => {
    const p = read([{ name: "docker.yaml", text: "nas:\n  host: 192.168.1.20\nmy-docker:\n  host: dockerproxy\n  port: 2375\n" }]);
    expect(p.files[0].as).toBe("Homepage Docker hosts");
    expect(p.integrations.map((i) => i.name)).toEqual(["my-docker"]);
    expect(p.skipped).toEqual([
      {
        what: "The Docker host nas",
        why: "It names no port: connect it as a Docker integration by hand, at the port Docker or its socket proxy listens on.",
        page: "integrations",
      },
    ]);
  });

  // #914: a host with TLS was ticked though its row said it wouldn't work.
  it("holds a host reached with TLS, saying why", () => {
    const p = read([{ name: "docker.yaml", text: "secure:\n  host: 10.0.0.2\n  port: 2376\n  tls:\n    caFile: ca.pem\n" }]);
    expect(p.integrations).toEqual([expect.objectContaining({ name: "secure", held: true, note: expect.stringContaining("TLS certificates") })]);
  });

  // #914: names were cut at 60, so long ones read the same.
  it("keeps long hosts' names apart", () => {
    const prefix = "docker-host-in-the-basement-rack-behind-the-water-heater-number";
    const yaml = Array.from({ length: 3 }, (_, i) => `${prefix}-0${i + 1}:\n  host: h${i}\n  port: 2375\n`).join("");
    const names = read([{ name: "docker.yaml", text: yaml }]).integrations.map((i) => i.name);
    expect(new Set(names).size).toBe(3);
    expect(names.every((n) => n.length <= 60)).toBe(true);
    expect(names[0]).toBe("docker-host-in-the-basement-rack-behind…ter-heater-number-01");
    // Two that would still read the same are numbered.
    const same = `${"x".repeat(30)}-same-middle-${"y".repeat(30)}`;
    const twins = read([{ name: "docker.yaml", text: `${same}a-tail-that-is-equal:\n  host: a\n  port: 1\n${same}b-tail-that-is-equal:\n  host: b\n  port: 1\n` }]);
    const [one, two] = twins.integrations.map((i) => i.name);
    expect(one).not.toBe(two);
    expect(two.length).toBeLessThanOrEqual(60);
    // An emoji where it's cut stays whole, or goes.
    const emoji = `${"d".repeat(38)}\u{1F433}${"e".repeat(30)}\u{1F433}${"f".repeat(19)}`;
    const [whale] = read([{ name: "docker.yaml", text: `"${emoji}":\n  host: w\n  port: 1\n` }]).integrations.map((i) => i.name);
    expect(whale.replace(/\u{1F433}/gu, "")).not.toMatch(/[\uD800-\uDFFF]/);
  });

  it("isn't taken for any other file", () => {
    expect(read([{ name: "x.yaml", text: "a:\n  host: h\n  port: 1\nb: 2" }]).files[0].as).toBeNull();
  });
});
