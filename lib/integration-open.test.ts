import { describe, it, expect } from "vitest";
import { integrationOf, openAddress, openPlace } from "./integration-open";
import { integrationSchema, type Integration } from "./schema";

// Where an integration opens in a browser (#1409).
const of = (over: object): Integration => integrationSchema.parse({ id: "photos", type: "sonarr", url: "http://sonarr:8989", ...over });
const APPS = [{ name: "Sonarr", url: "https://sonarr.example.com" }];
const opens = (i: Integration, apps = APPS, read?: (v: string) => string) => openAddress(i, [i], apps, read);

// #1231: what an app's editor offers, by the same match the other way round.
describe("integrationOf", () => {
  const sonarr = of({ id: "sonarr" });
  const at = (url: string, over: object = {}) => ({ name: "TV", url, ...over });

  it("is the one at the app's address, where it opens or where it's checked, or named as it is", () => {
    expect(integrationOf(at("http://sonarr:8989"), [sonarr])).toBe(sonarr);
    expect(integrationOf(at("https://tv.example.com", { checkUrl: "http://sonarr:8989/ping" }), [sonarr])).toBe(sonarr);
    expect(integrationOf(at("https://tv.example.com", { name: "Sonarr" }), [sonarr])).toBe(sonarr);
    expect(integrationOf(at("https://tv.example.com"), [sonarr])).toBeNull();
    expect(integrationOf(at("http://sonarr:8989"), [])).toBeNull();
  });

  it("is none that's another app's, nor a guess between two", () => {
    expect(integrationOf(at("http://sonarr:8989/calendar"), [sonarr], [{ name: "Sonarr", url: "http://sonarr:8989" }])).toBeNull();
    const twin = of({ id: "twin", name: "Sonarr twin" });
    expect(integrationOf(at("http://sonarr:8989"), [sonarr, twin])).toBeNull();
  });
});

describe("openAddress", () => {
  it("is the address given, else the matching app's, else its own", () => {
    expect(opens(of({ openUrl: "https://tv.example.com/" }))).toBe("https://tv.example.com");
    expect(opens(of({}))).toBe("https://sonarr.example.com");
    expect(opens(of({}), [])).toBe("http://sonarr:8989");
  });

  it("takes the app named for its kind for the one left unnamed, beside others that have a name", () => {
    const first = of({});
    const fourK = of({ id: "four-k", name: "Sonarr 4K", url: "http://sonarr4k:8989" });
    expect(openAddress(first, [first, fourK], APPS)).toBe("https://sonarr.example.com");
    expect(openAddress(fourK, [first, fourK], APPS)).toBe("http://sonarr4k:8989");
    // Two unnamed: the first is still "Sonarr", and the other "Sonarr 2".
    const second = { ...fourK, name: "" };
    expect(openAddress(first, [first, second], APPS)).toBe("https://sonarr.example.com");
    expect(openAddress(second, [first, second], APPS)).toBe("http://sonarr4k:8989");
    expect(openAddress(second, [first, second], [...APPS, { name: "Sonarr 2", url: "https://tv2.example.com" }])).toBe("https://tv2.example.com");
  });

  // #1474: it opened the address CtrlCenter reads, with nothing saying why.
  it("takes neither of two apps of its name, and says so", () => {
    const two = [...APPS, { name: "sonarr", url: "https://tv.example.com" }];
    expect(openPlace(of({}), [of({})], two)).toEqual({ url: "http://sonarr:8989", twins: "Sonarr" });
    // Unless one is at its address.
    expect(openPlace(of({}), [of({})], [...two, { name: "TV", url: "http://sonarr:8989" }])).toEqual({ url: "http://sonarr:8989", app: "TV" });
    expect(openPlace(of({}), [of({})], [])).toEqual({ url: "http://sonarr:8989" });
  });

  it("takes an app checked at the integration's address for the same service (#1406)", () => {
    expect(opens(of({}), [{ name: "TV shows", url: "https://tv.example.com", checkUrl: "http://sonarr:8989/ping" } as (typeof APPS)[number]])).toBe("https://tv.example.com");
  });

  // #1409's try-out: four services under paths of one address all opened the
  // one app that was there.
  it("never takes an app that's only on its host, nor one named for another", () => {
    const at = (id: string, type: string, url: string) => of({ id, type, url });
    const stats = { name: "Watch statistics", url: "https://stats.example.com", checkUrl: "http://10.0.0.5/tautulli" };
    const all = [at("tautulli", "tautulli", "http://10.0.0.5/tautulli"), at("prowlarr", "prowlarr", "http://10.0.0.5/prowlarr"), at("radarr", "radarr", "http://10.0.0.5/radarr")];
    expect(all.map((i) => openAddress(i, all, [stats, { name: "Radarr", url: "https://films.example.com" }]))).toEqual(["https://stats.example.com", "http://10.0.0.5/prowlarr", "https://films.example.com"]);
    expect(openAddress(all[2], [all[2]], [{ name: "Sonarr", url: "http://10.0.0.5/sonarr" }])).toBe("http://10.0.0.5/radarr");
    // Over it, it's the portal they share, or its own when it's alone.
    const portal = [{ name: "Home server", url: "http://10.0.0.5" }];
    expect(openAddress(all[1], all, portal)).toBe("http://10.0.0.5/prowlarr");
    expect(openAddress(all[1], [all[1]], portal)).toBe("http://10.0.0.5");
    // Under a proxy's own address is another's app.
    const proxy = at("edge", "traefik", "http://10.0.0.5");
    expect(openAddress(proxy, [proxy, at("tv", "sonarr", "http://sonarr:8989")], [{ name: "Sonarr", url: "http://10.0.0.5/sonarr" }])).toBe("http://10.0.0.5");
  });

  it("knows a service by the name people shorten it to, and says whose address it is", () => {
    const pve = of({ type: "proxmox", url: "https://10.0.0.4:8006" });
    expect(openPlace(pve, [pve], [{ name: "Proxmox", url: "https://pve.example.com" }])).toEqual({ url: "https://pve.example.com", app: "Proxmox" });
    expect(openPlace(pve, [pve], [])).toEqual({ url: "https://10.0.0.4:8006" });
  });

  it("reads one that's in the environment, and passes over one that isn't an address", () => {
    const i = of({ openUrl: "${TV_URL}" });
    expect(opens(i, APPS, (v) => v.replace("${TV_URL}", "https://tv.example.com"))).toBe("https://tv.example.com");
    expect(opens(i)).toBe("https://sonarr.example.com");
    expect(opens(of({ openUrl: "javascript:alert(1)" }))).toBe("https://sonarr.example.com");
  });

  it("leaves out a user and password", () => {
    expect(opens(of({ url: "http://admin:hunter2@sonarr:8989/tv/" }), [])).toBe("http://sonarr:8989/tv/");
  });

  it("is nowhere for one with no page of its own, unless it's given one", () => {
    expect(opens(of({ type: "gluetun" }), [])).toBeNull();
    expect(opens(of({ type: "gluetun", openUrl: "https://vpn.example.com" }), [])).toBe("https://vpn.example.com");
  });
});

// The matching by address and by name (#755, #1136).
describe("the app an integration opens at", () => {
  const pihole = integrationSchema.parse({ id: "dns", type: "pihole", url: "http://pi.hole/", apiKey: "k" });
  const target = (id: string, all: Integration[], apps: { name: string; url: string }[] = []) => openAddress(all.find((i) => i.id === id)!, all, apps);

  it("is the one at its address, else the one named for it", () => {
    expect(target("dns", [pihole])).toBe("http://pi.hole");
    expect(target("dns", [{ ...pihole, url: "pi.hole" }])).toBeNull();
    // The app people open, for the same service, over the address the
    // server reads: by host, else by name, and only when it's the one.
    const byHost = [{ name: "DNS", url: "http://pi.hole/admin/" }, { name: "Router", url: "http://192.168.1.1" }];
    expect(target("dns", [pihole], byHost)).toBe("http://pi.hole/admin/");
    const byName = [{ name: "Pi-hole", url: "https://dns.home.lan/admin" }];
    expect(target("dns", [{ ...pihole, url: "http://pihole:80" }], byName)).toBe("https://dns.home.lan/admin");
    // Another service on the same host, at another port, isn't it.
    const neighbour = [{ name: "Old NAS", url: "http://pi.hole:9" }];
    expect(target("dns", [pihole], neighbour)).toBe("http://pi.hole");
    const two = [...byName, { name: "pihole", url: "https://dns2.home.lan" }];
    expect(target("dns", [{ ...pihole, url: "http://pihole:80" }], two)).toBe("http://pihole");
  });
  // #1136: a second one's Open went to the app that was the first's.
  it("leaves an app that's another integration's to it, whatever it's named", () => {
    const second = integrationSchema.parse({ id: "dns2", type: "pihole", name: "Pi-hole 2", url: "http://10.0.0.6:8080", apiKey: "k" });
    const unnamed = { ...second, name: "Pi-hole" };
    const app = [{ name: "Pi-hole", url: "http://pi.hole/admin/" }];
    expect(target("dns", [pihole, second], app)).toBe("http://pi.hole/admin/");
    expect(target("dns2", [pihole, second], app)).toBe("http://10.0.0.6:8080");
    expect(target("dns2", [pihole, unnamed], app)).toBe("http://10.0.0.6:8080");
    // Its kind's name says nothing where there are two of the kind.
    const proxied = [{ name: "Pi-hole", url: "https://dns.home.lan/admin" }];
    expect(target("dns2", [pihole, second], proxied)).toBe("http://10.0.0.6:8080");
    expect(target("dns2", [pihole, second], [{ name: "Pi-hole 2", url: "https://dns2.home.lan" }])).toBe("https://dns2.home.lan");
  });

  it("tells services that share a host by their paths", () => {
    const at = (id: string, type: string, url: string) => integrationSchema.parse({ id, type, url });
    const subs = [at("bazarr", "bazarr", "http://bazarr:6767"), at("sonarr", "sonarr", "https://home.lan/sonarr"), at("lidarr", "lidarr", "https://home.lan/lidarr/")];
    const apps = ["Bazarr", "Sonarr", "Lidarr"].map((name) => ({ name, url: `https://home.lan/${name.toLowerCase()}` }));
    // Another's host, but not its place.
    expect(target("bazarr", subs, apps)).toBe("https://home.lan/bazarr");
    expect(target("lidarr", subs, apps)).toBe("https://home.lan/lidarr");
  });
  // #818's try-out: Traefik's dashboard is a 404 without its slash.
  it("keeps the slash a page's address ends in", () => {
    const traefik = integrationSchema.parse({ id: "edge", type: "traefik", url: "http://traefik:8080/" });
    expect(target("edge", [traefik])).toBe("http://traefik:8080");
    expect(target("edge", [traefik], [{ name: "Traefik", url: "http://traefik:8080/dashboard/" }])).toBe("http://traefik:8080/dashboard/");
  });
  // #818's try-out: Caddy's Open showed a blank page, its metrics site's.
  it("is nowhere for one with nothing to open, but for its app", () => {
    const caddy = integrationSchema.parse({ id: "proxy", type: "caddy", url: "http://caddy:9180" });
    expect(target("proxy", [caddy])).toBeNull();
    expect(target("proxy", [caddy], [{ name: "Caddy", url: "https://caddy.home.lan" }])).toBe("https://caddy.home.lan");
  });
});
