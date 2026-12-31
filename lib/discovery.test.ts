import { describe, it, expect } from "vitest";
import { serviceOfImage } from "./services/ids";
import {
  addressKey,
  caddyAddress,
  foundFromContainer,
  foundFromTruenasApp,
  guessIcon,
  iconIndexOf,
  behindProxy,
  foundFromRoute,
  imageNames,
  integrationOffers,
  routeAddress,
  type ProxyRoute,
  isAdded,
  labelIcon,
  mergeFound,
  portalAddress,
  prettyName,
  traefikAddress,
  type DockerListing,
  type FoundService,
  type TruenasListing,
} from "./discovery";

// Services found on the admin's servers (#542).
const icons = iconIndexOf({
  immich: { aliases: [] },
  "home-assistant": { aliases: ["ha", "Smart Home"] },
  aliyun: { aliases: ["cloud", "Alibaba Cloud"] },
  tos: { aliases: ["NAS", "TerraMaster"] },
  surfshark: { aliases: ["surfshark-vpn"] },
  jellyfin: {},
  vaultwarden: { aliases: ["bitwarden-rs"] },
  qbittorrent: { aliases: ["qbit"] },
  sonarr: {},
});

describe("names and addresses", () => {
  it("makes a name of an app's or a container's", () => {
    expect(prettyName("home-assistant")).toBe("Home Assistant");
    expect(prettyName("ix-paperless_ngx")).toBe("Paperless Ngx");
  });

  it("puts the machine's address in place of 0.0.0.0 in a portal", () => {
    expect(portalAddress("http://0.0.0.0:30013/", "nas.lan")).toBe("http://nas.lan:30013");
    expect(portalAddress("https://photos.example.com/admin", "nas.lan")).toBe("https://photos.example.com/admin");
    expect(portalAddress("http://0.0.0.0:8080/", "fd00::5")).toBe("http://[fd00::5]:8080");
    expect(portalAddress("ftp://0.0.0.0:21", "nas.lan")).toBeNull();
  });

  it("reads Traefik's router: its host, path and scheme", () => {
    expect(traefikAddress({ "traefik.http.routers.x.rule": "Host(`app.example.com`)" })).toBe("https://app.example.com");
    expect(
      traefikAddress({
        "traefik.http.routers.x.rule": "Host(`app.lan`) && PathPrefix(`/admin`)",
        "traefik.http.routers.x.entrypoints": "web",
      })
    ).toBe("http://app.lan/admin");
    // The router with TLS beats the one that redirects to it.
    expect(
      traefikAddress({
        "traefik.http.routers.plain.rule": "Host(`a.lan`)",
        "traefik.http.routers.plain.entrypoints": "web",
        "traefik.http.routers.secure.rule": "Host(`b.lan`)",
        "traefik.http.routers.secure.tls": "true",
      })
    ).toBe("https://b.lan");
    expect(traefikAddress({ "traefik.enable": "false", "traefik.http.routers.x.rule": "Host(`a.lan`)" })).toBeNull();
    expect(traefikAddress({ "traefik.http.routers.x.rule": "HostRegexp(`{sub:.+}.lan`)" })).toBeNull();
  });

  it("reads Caddy's site address, passing over what isn't one", () => {
    expect(caddyAddress({ caddy: "radarr.lan", "caddy.reverse_proxy": "{{upstreams 7878}}" })).toBe("https://radarr.lan");
    expect(caddyAddress({ caddy: "http://radarr.lan, radarr.example.com" })).toBe("http://radarr.lan");
    expect(caddyAddress({ caddy: "(snippet)", caddy_1: "b.lan" })).toBe("https://b.lan");
    expect(caddyAddress({ caddy: ":8080" })).toBeNull();
    expect(caddyAddress({ caddy: "*.example.com" })).toBeNull();
  });

  it("compares addresses by host, port and path", () => {
    expect(addressKey("http://NAS:80/")).toBe(addressKey("http://nas"));
    expect(addressKey("https://nas")).not.toBe(addressKey("http://nas"));
    expect(addressKey("not a url")).toBeNull();
  });
});

describe("icons", () => {
  it("names an image by its last part, and a part by its app", () => {
    expect(imageNames("ghcr.io/immich-app/immich-server:release")).toEqual(["immich-server", "immich"]);
    expect(imageNames("vaultwarden/server@sha256:abc")).toEqual(["server", "vaultwarden"]);
    expect(imageNames("lscr.io/linuxserver/sonarr:latest")).toEqual(["sonarr"]);
  });

  it("finds an icon by name or alias, and none without the set", () => {
    expect(guessIcon(["Home Assistant"], icons)).toBe("home-assistant");
    expect(guessIcon(["ha"], icons)).toBe("home-assistant");
    expect(guessIcon(["Surfshark VPN"], icons)).toBe("surfshark");
    expect(guessIcon(["nothing", "immich"], icons)).toBe("immich");
    expect(guessIcon(["immich"], null)).toBe("");
    // CtrlCenter's own, which the set doesn't have (#1400).
    expect(guessIcon(["CtrlCenter"], null)).toBe("/icon.svg");
  });

  // #759: cloud.home.lan, named Cloud, got Alibaba Cloud's logo by its
  // alias "cloud"; a NAS got TerraMaster's.
  it("doesn't take another brand's icon for a word that describes it", () => {
    expect(guessIcon(["Cloud"], icons)).toBe("");
    expect(guessIcon(["NAS"], icons)).toBe("");
    expect(guessIcon(["Smart Home"], icons)).toBe("");
    // Its own name still finds it.
    expect(guessIcon(["aliyun"], icons)).toBe("aliyun");
  });

  it("takes a label's icon as CtrlCenter stores one", () => {
    expect(labelIcon("sonarr.png", icons)).toBe("sonarr");
    expect(labelIcon("https://example.com/x.png", icons)).toBe("https://example.com/x.png");
    expect(labelIcon("/icons/mine.png", icons)).toBe("");
    expect(labelIcon(undefined, icons)).toBe("");
  });

  // #1418: Material's and selfh.st's are named here as Homepage names them.
  it("takes one from the set its name says, and Simple Icons' as the same thing's", () => {
    const all = iconIndexOf({ sonarr: {}, nodejs: {} }, new Set(), { selfhst: ["sonarr", "sonarr-light", "apprise"], mdi: ["nas", "flask-outline"] });
    expect(["mdi-nas", "MDI-NAS.svg", "mdi-flask-outline-#f0d453", "sh-sonarr.webp", "sh-sonarr-light"].map((n) => labelIcon(n, all))).toEqual(["mdi-nas", "mdi-nas", "mdi-flask-outline", "sh-sonarr", "sh-sonarr-light"]);
    expect(["si-sonarr", "si-nodedotjs", "si-apprise"].map((n) => labelIcon(n, all))).toEqual(["sonarr", "nodejs", "sh-apprise"]);
    // Home Assistant's way of writing them.
    expect(["mdi:nas", "sh:sonarr", "si:nodedotjs"].map((n) => labelIcon(n, all))).toEqual(["mdi-nas", "sh-sonarr", "nodejs"]);
    // Not in the set: left to the guess, but for one another set has.
    expect(["mdi-github", "si-nothing", "sh-nothing", "sh-nodejs"].map((n) => labelIcon(n, all))).toEqual(["", "", "", "nodejs"]);
    // Offline, what the sets may have is kept.
    expect(["mdi-nas", "sh-sonarr", "si-sonarr"].map((n) => labelIcon(n, null))).toEqual(["mdi-nas", "sh-sonarr", ""]);
  });

  it("guesses from selfh.st's what dashboard-icons doesn't have, and never from Material's", () => {
    const all = iconIndexOf({ plex: {} }, new Set(), { selfhst: ["plex", "apprise", "apprise-dark"], mdi: ["printer"] });
    expect(["Plex", "Apprise", "apprise dark", "Printer"].map((n) => guessIcon([n], all))).toEqual(["plex", "sh-apprise", "", ""]);
  });
});

const place = { integration: "portainer", from: "Portainer", environment: 1, host: "docker.lan" };
const container = (over: Partial<DockerListing>): DockerListing => ({ name: "c", image: "", labels: {}, ports: [], ...over });

describe("a container found", () => {
  it("is found by CtrlCenter's labels, which beat Homepage's", () => {
    const f = foundFromContainer(
      container({
        name: "media-plex-1",
        labels: {
          "ctrlcenter.name": "Plex",
          "homepage.name": "Plex (old)",
          "homepage.href": "https://plex.lan",
          "homepage.icon": "plex.png",
          "homepage.group": "Media",
          "homepage.description": "Movies",
          "com.docker.compose.project": "media",
          "com.docker.compose.service": "plex",
        },
      }),
      place,
      icons
    );
    expect(f).toEqual({
      key: "docker:portainer:1:media/plex",
      source: "docker",
      from: "Portainer",
      name: "Plex",
      subtitle: "Movies",
      url: "https://plex.lan",
      machine: "docker.lan",
      icon: "plex",
      group: "Media",
      via: "label",
      integration: null,
      check: { type: "http" },
    });
  });

  it("is found by a route, named for its compose service", () => {
    const f = foundFromContainer(
      container({
        name: "media-sonarr-1",
        image: "lscr.io/linuxserver/sonarr",
        labels: { "com.docker.compose.service": "sonarr", "traefik.http.routers.s.rule": "Host(`sonarr.lan`)" },
      }),
      place,
      icons
    );
    expect(f).toMatchObject({ name: "Sonarr", url: "https://sonarr.lan", via: "traefik", icon: "sonarr" });
  });

  it("falls back to its published port on the environment's address", () => {
    const f = foundFromContainer(
      container({ name: "qbit", labels: { "ctrlcenter.name": "qBittorrent" }, ports: [{ public: 0, private: 6881, type: "udp" }, { public: 8080, private: 8080, type: "tcp" }] }),
      place,
      icons
    );
    expect(f).toMatchObject({ url: "http://docker.lan:8080", via: "port", icon: "qbittorrent" });
  });

  it("leaves alone one unlabelled and unrouted, one switched off, and one with no address", () => {
    expect(foundFromContainer(container({ name: "postgres", ports: [{ public: 5432, private: 5432, type: "tcp" }] }), place, icons)).toBeNull();
    expect(
      foundFromContainer(container({ labels: { "ctrlcenter.enable": "false", "traefik.http.routers.x.rule": "Host(`a.lan`)" } }), place, icons)
    ).toBeNull();
    expect(foundFromContainer(container({ labels: { "homepage.name": "Thing" } }), place, icons)).toBeNull();
  });
});

const truenas = { integration: "nas", from: "TrueNAS", host: "nas.lan" };
const app = (over: Partial<TruenasListing>): TruenasListing => ({
  name: "jellyfin",
  title: "Jellyfin",
  catalog: "jellyfin",
  icon: "https://media.sys.truenas.net/apps/jellyfin/icons/icon.png",
  portals: [],
  ports: [],
  images: [],
  ...over,
});

describe("a TrueNAS app found", () => {
  it("is found at its web portal, Web UI first, with the catalog's title", () => {
    const f = foundFromTruenasApp(app({ portals: [["Admin", "http://0.0.0.0:9000/"], ["Web UI", "http://0.0.0.0:30013/"]] }), truenas, icons);
    expect(f).toEqual({
      key: "truenas:nas:jellyfin",
      source: "truenas",
      from: "TrueNAS",
      name: "Jellyfin",
      subtitle: "",
      url: "http://nas.lan:30013",
      machine: "nas.lan",
      icon: "jellyfin",
      group: "",
      via: "portal",
      // Jellyfin's image, whose integration it is offered (#545).
      integration: "jellyfin",
      check: { type: "http" },
    });
  });

  it("is named as the admin named it, when that isn't the catalog's name", () => {
    const f = foundFromTruenasApp(app({ name: "jellyfin-kids", portals: [["Web UI", "http://0.0.0.0:30014/"]] }), truenas, icons);
    expect(f?.name).toBe("Jellyfin Kids");
  });

  it("without a portal, is checked at its first published port", () => {
    const f = foundFromTruenasApp(
      app({ name: "vaultwarden", title: "Vaultwarden", catalog: "vaultwarden", ports: [30032], images: ["vaultwarden/server:latest"] }),
      truenas,
      icons
    );
    expect(f).toMatchObject({ url: "http://nas.lan:30032", via: "port", check: { type: "tcp", port: 30032 }, icon: "vaultwarden" });
  });

  it("takes TrueNAS's own icon when the set has none, and skips an app with no address", () => {
    expect(foundFromTruenasApp(app({ name: "odd", title: "Odd", catalog: "odd", portals: [["Web UI", "http://0.0.0.0:1/"]] }), truenas, icons)?.icon).toBe(
      "https://media.sys.truenas.net/apps/jellyfin/icons/icon.png"
    );
    expect(foundFromTruenasApp(app({}), truenas, icons)).toBeNull();
  });
});

describe("against what's there", () => {
  const f = (over: Partial<FoundService>): FoundService => ({
    key: "k",
    source: "truenas",
    from: "TrueNAS",
    name: "Jellyfin",
    subtitle: "",
    url: "http://nas.lan:30013",
    icon: "",
    group: "",
    via: "portal",
    integration: null,
    check: { type: "http" },
    ...over,
  });

  it("is added when an app has its address, or its name on its host", () => {
    expect(isAdded(f({}), [{ name: "Media", url: "http://NAS.lan:30013/" }])).toBe(true);
    expect(isAdded(f({}), [{ name: "jellyfin ", url: "https://nas.lan:8920" }])).toBe(true);
    expect(isAdded(f({ machine: "nas.lan", url: "https://jf.home.lan" }), [{ name: "Jellyfin", url: "http://nas.lan:8096" }])).toBe(true);
    expect(isAdded(f({}), [{ name: "Plex", url: "http://nas.lan:32400" }])).toBe(false);
    // One opened through a proxy and checked where the service is (#1406).
    expect(isAdded(f({}), [{ name: "Films", url: "https://films.example.com", checkUrl: "http://nas.lan:30013" }])).toBe(true);
    // The name alone is no match (#658): a Jellyfin elsewhere is another.
    expect(isAdded(f({}), [{ name: "jellyfin ", url: "https://elsewhere" }])).toBe(false);
  });

  it("merges the lists, the first to name a service on a machine keeping it", () => {
    const docker = f({ key: "docker:p:1:jellyfin", source: "docker", url: "https://jellyfin.lan", via: "traefik", machine: "nas.lan" });
    const merged = mergeFound([
      [docker],
      [
        f({ machine: "nas.lan" }),
        f({ key: "truenas:nas:immich", name: "Immich", url: "http://nas.lan:30041", machine: "nas.lan" }),
        // The same name on a second TrueNAS is a second service (#658).
        f({ key: "truenas:nas2:jellyfin", url: "http://nas2.lan:30013", machine: "nas2.lan" }),
      ],
    ]);
    expect(merged.map((m) => m.key)).toEqual(["docker:p:1:jellyfin", "truenas:nas:immich", "truenas:nas2:jellyfin"]);
  });
});

describe("integrations for known images (#543)", () => {
  it("knows an integration's image from any publisher, and its TrueNAS catalog name", () => {
    expect(serviceOfImage("lscr.io/linuxserver/sonarr:latest")).toBe("sonarr");
    expect(serviceOfImage("ghcr.io/hotio/radarr:release@sha256:abc")).toBe("radarr");
    expect(serviceOfImage("adguard/adguardhome")).toBe("adguard");
    expect(serviceOfImage("adguard-home")).toBe("adguard");
    expect(serviceOfImage("fallenbagel/jellyseerr:2")).toBe("seerr");
    // "server" alone is anyone's (#1166).
    expect(serviceOfImage("ghcr.io/gotify/server:latest")).toBe("gotify");
    expect(serviceOfImage("vaultwarden/server")).toBeNull();
    expect(serviceOfImage("portainer/agent")).toBeNull();
    expect(serviceOfImage("postgres:16")).toBeNull();
  });

  it("finds an unlabelled container by its image, at the port its page is on", () => {
    const f = foundFromContainer(
      container({
        name: "qbit",
        image: "lscr.io/linuxserver/qbittorrent",
        ports: [
          { public: 6881, private: 6881, type: "tcp" },
          { public: 18080, private: 8080, type: "tcp" },
        ],
      }),
      place,
      icons
    );
    expect(f).toMatchObject({ name: "Qbit", url: "http://docker.lan:18080", via: "port", integration: "qbittorrent" });
    // https where the page is.
    expect(
      foundFromContainer(container({ name: "portainer", image: "portainer/portainer-ce", ports: [{ public: 9443, private: 9443, type: "tcp" }] }), place, icons)
        ?.url
    ).toBe("https://docker.lan:9443");
    // Gluetun has no page, and a known image with no published port, no address.
    expect(foundFromContainer(container({ image: "qmcgaw/gluetun", ports: [{ public: 8000, private: 8000, type: "tcp" }] }), place, icons)).toBeNull();
    expect(foundFromContainer(container({ image: "lscr.io/linuxserver/sonarr" }), place, icons)).toBeNull();
  });

  it("names a TrueNAS app's integration by its catalog name or its images", () => {
    expect(foundFromTruenasApp(app({ name: "tv", catalog: "sonarr", title: "Sonarr", portals: [["Web UI", "http://0.0.0.0:30113/"]] }), truenas, icons)?.integration).toBe("sonarr");
    expect(
      foundFromTruenasApp(app({ name: "dns", catalog: "dns", title: "DNS", images: ["adguard/adguardhome:latest"], portals: [["Web UI", "http://0.0.0.0:30004/"]] }), truenas, icons)
        ?.integration
    ).toBe("adguard");
  });

  it("offers an integration unless one is set up for the service", () => {
    const sonarr = { key: "a", url: "https://sonarr.lan", integration: "sonarr" as const };
    const sonarr4k = { key: "b", url: "https://sonarr4k.lan", integration: "sonarr" as const };
    const plex = { key: "c", url: "https://plex.lan", integration: null };
    expect(integrationOffers([sonarr, plex], [])).toEqual(new Set(["a"]));
    // Set up at its address.
    expect(integrationOffers([sonarr], [{ type: "sonarr", url: "https://SONARR.lan/" }])).toEqual(new Set());
    // Set up at another address (its IP): taken to be the same one.
    expect(integrationOffers([sonarr], [{ type: "sonarr", url: "http://10.0.0.5:8989" }])).toEqual(new Set());
    // A second Sonarr is more than the one set up.
    expect(integrationOffers([sonarr, sonarr4k], [{ type: "sonarr", url: "https://sonarr.lan" }])).toEqual(new Set(["b"]));
    expect(integrationOffers([sonarr], [{ type: "radarr", url: "https://sonarr.lan" }])).toEqual(new Set(["a"]));
  });
});

describe("behind Nginx Proxy Manager (#653)", () => {
  const route = (over: Partial<ProxyRoute>): ProxyRoute => ({
    integration: "npm",
    from: "Nginx Proxy Manager",
    id: 4,
    domains: ["sonarr.home.lan"],
    https: true,
    restricted: false,
    forwardScheme: "http",
    forwardHost: "sonarr",
    forwardPort: 8989,
    ...over,
  });
  const atPort: FoundService = {
    key: "docker:p:1:media/sonarr",
    source: "docker",
    from: "Portainer",
    name: "Sonarr",
    subtitle: "",
    url: "http://docker.lan:8989",
    icon: "sonarr",
    group: "",
    via: "port",
    integration: "sonarr",
    check: { type: "http" },
  };

  it("offers a route at its first domain that isn't a wildcard, over https with a certificate", () => {
    expect(routeAddress(route({ domains: ["*.home.lan", "a.home.lan"] }))).toBe("https://a.home.lan");
    expect(routeAddress(route({ https: false }))).toBe("http://sonarr.home.lan");
    expect(routeAddress(route({ domains: ["*.home.lan"] }))).toBeNull();
  });

  it("puts a service found at a port behind its domain, keeping the port for an integration", () => {
    expect(behindProxy(atPort, route({}))).toMatchObject({ url: "https://sonarr.home.lan", direct: "http://docker.lan:8989", via: "npm" });
    // A label's address is the admin's own.
    expect(behindProxy({ ...atPort, via: "label", url: "https://mine.lan" }, route({})).url).toBe("https://mine.lan");
  });

  it("makes a service of a route to nothing found, named for its domain", () => {
    expect(foundFromRoute(route({ domains: ["requests.home.lan"], forwardHost: "jellyseerr", forwardPort: 5055 }), icons)).toEqual({
      key: "npm:npm:4",
      source: "npm",
      from: "Nginx Proxy Manager",
      name: "Requests",
      subtitle: "",
      url: "https://requests.home.lan",
      direct: "http://jellyseerr:5055",
      icon: "",
      group: "",
      via: "npm",
      integration: "seerr",
      check: { type: "http" },
    });
  });

  it("doesn't offer an integration twice for one connected at the address past the proxy", () => {
    const f = { key: "a", url: "https://sonarr.home.lan", direct: "http://docker.lan:8989", integration: "sonarr" as const };
    expect(integrationOffers([f], [{ type: "sonarr", url: "http://docker.lan:8989" }])).toEqual(new Set());
  });
});

describe("matching proxy routes to services found (#653)", () => {
  const svc = (name: string, url: string, service?: string): import("./discovery-server").Found => ({
    f: { key: name, source: "docker", from: "Portainer", name, subtitle: "", url, icon: "", group: "", via: "port", integration: null, check: { type: "http" } },
    targets: [url.replace(/^https?:\/\//, "")],
    ...(service ? { service: { name: service, ports: [80] } } : {}),
  });
  const route = (id: number, domain: string, host: string, port: number, over: Partial<ProxyRoute> = {}): ProxyRoute => ({
    integration: "npm", from: "NPM", id, domains: [domain], https: true, restricted: false, forwardScheme: "http", forwardHost: host, forwardPort: port, ...over,
  });

  it("reads a compose service's name only when it's the only one of that name", async () => {
    const { throughProxies } = await import("./discovery-server");
    const two = [svc("Wiki", "http://a.lan:8081", "web"), svc("Blog", "http://a.lan:8082", "web")];
    const r = await throughProxies(two, [route(1, "wiki.home.lan", "web", 80)], null);
    expect(r.matched.map((f) => f.url)).toEqual(["http://a.lan:8081", "http://a.lan:8082"]);
    expect(r.own.map((f) => f.url)).toEqual(["https://wiki.home.lan"]);
    const one = await throughProxies([svc("Wiki", "http://a.lan:8081", "web")], [route(1, "wiki.home.lan", "web", 80)], null);
    expect(one.matched[0].url).toBe("https://wiki.home.lan");
  });

  it("prefers a usable address over a wildcard, and keeps every route to a service its own", async () => {
    const { throughProxies } = await import("./discovery-server");
    const r = await throughProxies(
      [svc("Sonarr", "http://10.0.0.5:8989")],
      [route(1, "*.apps.lan", "10.0.0.5", 8989), route(2, "sonarr.lan", "10.0.0.5", 8989, { https: false }), route(3, "old.lan", "10.0.0.5", 8989)],
      null
    );
    expect(r.matched[0].url).toBe("https://old.lan");
    expect(r.own).toEqual([]);
  });

  it("counts a service as added by the address it answers at past the proxy", () => {
    expect(isAdded({ name: "Tautulli", url: "https://tautulli.lan", direct: "http://docker.lan:8181" }, [{ name: "Plex Stats", url: "http://docker.lan:8181" }])).toBe(true);
  });
});
