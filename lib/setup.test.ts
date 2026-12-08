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
      // A repeat isn't skipped, only left out.
      skipped: ["ftp://x", "not a url!"],
      names: {},
    });
  });

  // #788: an IP address alone names nothing, so a line can say the name.
  it("takes a name written before the address", () => {
    expect(parsePasted("AdGuard Home http://192.168.1.2\n  Home lab  10.0.0.5:8080\nnas.lan")).toEqual({
      urls: ["http://192.168.1.2", "http://10.0.0.5:8080", "http://nas.lan"],
      skipped: [],
      names: { "http://192.168.1.2": "AdGuard Home", "http://10.0.0.5:8080": "Home lab" },
    });
    expect(parsePasted("Router: http://192.168.1.1\nNextcloud - https://cloud.lan").names).toEqual({ "http://192.168.1.1": "Router", "https://cloud.lan": "Nextcloud" });
    // Two addresses on a line are two apps, not a name and an address.
    expect(parsePasted("http://nas.lan http://plex.lan:32400")).toEqual({ urls: ["http://nas.lan", "http://plex.lan:32400"], skipped: [], names: {} });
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
    expect(setupWaiting(cfg({ setupStep: 3 }, [{}]))).toEqual({ step: 4, of: 5 });
    expect(setupWaiting(cfg({}))).toEqual({ step: 1, of: 5 });
  });
  it("is null once it's finished, or for a config written by hand", () => {
    expect(setupWaiting(cfg({ setupComplete: true, setupStep: 2 }))).toBeNull();
    expect(setupWaiting(cfg({}, [{}]))).toBeNull();
  });
});
