import { describe, it, expect } from "vitest";
import { integrationOf, openAddress, openPlace } from "./integration-open";
import { integrationSchema, type Integration } from "./schema";

// Where an integration opens in a browser (#1409). The matching by address
// and by name is tested beside the lighter ones, in monitor-detail.test.ts.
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
