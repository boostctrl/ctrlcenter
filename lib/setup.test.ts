import { describe, it, expect } from "vitest";
import { appNameFromUrl, appOfPort, needsSetup, parsePasted, setupWaiting } from "./setup";
import { configSchema } from "./schema";
import { migrateV2toV3 } from "./config-migrate-v3";

// The first-run setup (#304).
describe("needsSetup", () => {
  it("is true only for a fresh install that hasn't finished or skipped it", () => {
    const fresh = configSchema.parse({});
    expect(needsSetup(fresh)).toBe(true);
    expect(needsSetup({ ...fresh, settings: { ...fresh.settings, setupComplete: true } })).toBe(false);
    const withApp = configSchema.parse({ apps: [{ id: "a", name: "A", url: "https://a.test" }] });
    expect(needsSetup(withApp)).toBe(false);
  });

  // #681: its second step adds apps, which ended a setup left partway.
  it("stays until finished or skipped once started, though it added apps", () => {
    const started = configSchema.parse({
      settings: { setupStep: 2 },
      apps: [{ id: "a", name: "A", url: "https://a.test" }],
    });
    expect(needsSetup(started)).toBe(true);
    expect(needsSetup({ ...started, settings: { ...started.settings, setupComplete: true } })).toBe(false);
  });

  // #910: a step that isn't one was left out of the read, and the setup,
  // which had added apps, could no longer be reached.
  it("stays reachable with a stored step that isn't one", () => {
    const apps = [{ id: "a", name: "A", url: "https://a.test" }];
    for (const [stored, read] of [[9, 4], [-1, 0], ["abc", 0], [2.5, 2]] as const) {
      const config = configSchema.parse({ settings: { setupStep: stored }, apps });
      expect(config.settings.setupStep).toBe(read);
      expect(needsSetup(config)).toBe(true);
    }
    // An empty value is no step: with apps, a config written by hand.
    expect(needsSetup(configSchema.parse({ settings: { setupStep: null }, apps }))).toBe(false);
  });

  it("never shows to an upgraded 2.x install, apps or none", () => {
    for (const apps of [[], [{ id: "a", name: "A", url: "https://a.test" }]]) {
      const upgraded = configSchema.parse(migrateV2toV3({ schemaVersion: 2, settings: {}, apps }).value);
      expect(needsSetup(upgraded)).toBe(false);
    }
  });
});

describe("pasted apps", () => {
  it("finds the URLs, adds a missing scheme, and says what it skipped", () => {
    expect(parsePasted("jellyfin.lan:8096\nhttps://nas.lan/ , ftp://x\nnot a url!\nhttps://nas.lan\n\n")).toEqual({
      urls: ["http://jellyfin.lan:8096", "https://nas.lan"],
      // A repeat isn't skipped, only added once, and said to be (#871).
      skipped: ["ftp://x", "not a url!"],
      names: {},
      repeated: ["https://nas.lan"],
    });
  });

  // #788: an IP address alone names nothing, so a line can say the name.
  it("takes a name written before the address", () => {
    expect(parsePasted("AdGuard Home http://192.168.1.2\n  Home lab  10.0.0.5:8080\nnas.lan")).toEqual({
      urls: ["http://192.168.1.2", "http://10.0.0.5:8080", "http://nas.lan"],
      skipped: [],
      names: { "http://192.168.1.2": "AdGuard Home", "http://10.0.0.5:8080": "Home lab" },
      repeated: [],
    });
    expect(parsePasted("Router: http://192.168.1.1\nNextcloud - https://cloud.lan").names).toEqual({ "http://192.168.1.1": "Router", "https://cloud.lan": "Nextcloud" });
    // Two addresses on a line are two apps, not a name and an address.
    expect(parsePasted("http://nas.lan http://plex.lan:32400")).toEqual({ urls: ["http://nas.lan", "http://plex.lan:32400"], skipped: [], names: {}, repeated: [] });
  });

  // #871: a name after the address was skipped as "not addresses".
  it("takes a name written after the address", () => {
    expect(parsePasted("http://10.0.0.7 NAS\n10.0.0.8:8080 - Home lab\nnot a url")).toEqual({
      urls: ["http://10.0.0.7", "http://10.0.0.8:8080"],
      skipped: ["not a url"],
      names: { "http://10.0.0.7": "NAS", "http://10.0.0.8:8080": "Home lab" },
      repeated: [],
    });
    // A name that looks like a host, after a written-out address, is still
    // its name; two bare hosts are still two apps.
    // In brackets, the name is what's in them.
    expect(parsePasted("http://10.0.0.7 (NAS)\n(Home lab) http://10.0.0.8\nhttp://10.0.0.9 Plex (old)").names).toEqual({
      "http://10.0.0.7": "NAS",
      "http://10.0.0.8": "Home lab",
      "http://10.0.0.9": "Plex (old)",
    });
    expect(parsePasted("http://10.0.0.7 my.nas")).toEqual({ urls: ["http://10.0.0.7"], skipped: [], names: { "http://10.0.0.7": "my.nas" }, repeated: [] });
    expect(parsePasted("nas.lan plex.lan").urls).toEqual(["http://nas.lan", "http://plex.lan"]);
  });

  // #871: twelve lines, one of them twice, read as "11 apps" without a word.
  it("says which addresses were given more than once", () => {
    const { urls, repeated } = parsePasted("http://a.lan\nA http://a.lan\nhttp://b.lan\nhttp://a.lan/");
    expect(urls).toEqual(["http://a.lan", "http://b.lan"]);
    expect(repeated).toEqual(["http://a.lan"]);
  });

  it("names an app after its host", () => {
    expect(appNameFromUrl("http://jellyfin.lan:8096")).toBe("Jellyfin");
    expect(appNameFromUrl("https://photos.example.com")).toBe("Photos");
    expect(appNameFromUrl("http://192.168.1.10")).toBe("192.168.1.10");
  });

  // #685: an address that's only an IP is named by a well-known port.
  it("names an IP's app by its port when that's well known", () => {
    expect(appNameFromUrl("http://192.168.1.20:8096")).toBe("Jellyfin");
    expect(appNameFromUrl("http://10.0.0.5:32400")).toBe("Plex");
    expect(appNameFromUrl("https://192.168.1.2:9443")).toBe("Portainer");
    expect(appNameFromUrl("http://localhost:8123")).toBe("Home Assistant");
    // Too common to say, or not known: the address it is.
    expect(appNameFromUrl("http://192.168.1.10:8080")).toBe("192.168.1.10");
    expect(appNameFromUrl("http://192.168.1.10:12345")).toBe("192.168.1.10");
    // Shared: Cockpit's 9090 isn't Prometheus, nor Mealie's 9000 Portainer.
    expect(appNameFromUrl("https://192.168.1.10:9090")).toBe("192.168.1.10");
    expect(appNameFromUrl("http://192.168.1.10:9000")).toBe("192.168.1.10");
    // A host names itself, whatever its port.
    expect(appNameFromUrl("http://media.lan:8096")).toBe("Media");
    expect(appOfPort(3000)).toBeNull();
  });
});

// #789: where a setup left half-way resumes, for the home page's line.
describe("setupWaiting (#789)", () => {
  const cfg = (settings: object, apps: unknown[] = []) =>
    ({ settings, apps, bookmarks: [] }) as unknown as Parameters<typeof setupWaiting>[0];
  it("names the step it waits at, counted from 1", () => {
    expect(setupWaiting(cfg({ setupStep: 3 }, [{}]))).toEqual({ step: 4, of: 5, started: true });
    // Nothing saved yet isn't a setup left half-way (#910).
    expect(setupWaiting(cfg({}))).toEqual({ step: 1, of: 5, started: false });
  });
  it("is null once it's finished, or for a config written by hand", () => {
    expect(setupWaiting(cfg({ setupComplete: true, setupStep: 2 }))).toBeNull();
    expect(setupWaiting(cfg({}, [{}]))).toBeNull();
  });
});
