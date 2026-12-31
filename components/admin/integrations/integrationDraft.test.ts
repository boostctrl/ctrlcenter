import { describe, it, expect } from "vitest";
import { SECRET_PLACEHOLDER, configSchema, integrationSchema } from "@/lib/schema";
import {
  asStored,
  blankIntegration,
  boardsShowing,
  boardsWithSensors,
  envVariableExample,
  tileBoards,
  tileReach,
  tilesOf,
  integrationPayload,
  integrationSummaries,
  newIntegrationId,
  asksWhereItOpens,
  openHint,
  shownSecret,
  typedSecret,
  validateIntegration,
} from "./integrationDraft";

// What an integration's editor stores, refuses to store, and says of its
// sections (#586).
const nas = integrationSchema.parse({ id: "nas", type: "truenas", name: " NAS ", url: " https://nas.lan ", apiKey: "k" });

describe("an integration's draft", () => {
  it("stores names and addresses trimmed, and the alert conditions in one order", () => {
    expect(integrationPayload({ ...nas, alertOn: ["pool", "app"] })).toMatchObject({ name: "NAS", url: "https://nas.lan", alertOn: ["app", "pool"] });
    expect("alertOn" in integrationPayload({ ...nas, alertOn: [] })).toBe(false);
  });

  it("stores a condition's time only while its switch is on and it isn't the type's own (#540)", () => {
    const qb = integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://qb.lan", username: "u", password: "p" });
    expect(integrationPayload({ ...qb, alertOn: ["stalled"], alertAfter: { stalled: 45 } }).alertAfter).toEqual({ stalled: 45 });
    // The type's own half hour needn't be written down.
    expect("alertAfter" in integrationPayload({ ...qb, alertOn: ["stalled"], alertAfter: { stalled: 30 } })).toBe(false);
    // Switched off, its time goes with it; a time for a condition the type hasn't is dropped.
    expect("alertAfter" in integrationPayload({ ...qb, alertAfter: { stalled: 45 } })).toBe(false);
    expect(integrationPayload({ ...qb, alertOn: ["stalled"], alertAfter: { stalled: 45, pool: 9 } }).alertAfter).toEqual({ stalled: 45 });
    // Held to the condition's limits.
    expect(integrationPayload({ ...qb, alertOn: ["stalled"], alertAfter: { stalled: 2 } }).alertAfter).toEqual({ stalled: 5 });
  });

  it("stores a condition's number the same way (#1443)", () => {
    const seerr = integrationSchema.parse({ id: "seerr", type: "seerr", url: "http://seerr.lan", apiKey: "k", alertOver: { waiting: 0 } });
    expect(integrationPayload({ ...seerr, alertOn: ["waiting"] }).alertOver).toEqual({ waiting: 0 });
    expect("alertOver" in integrationPayload({ ...seerr, alertOn: ["waiting"], alertOver: { waiting: 5 } })).toBe(false);
    expect("alertOver" in integrationPayload(seerr)).toBe(false);
  });

  it("keeps what it guards only for a type that stands guard (#205)", () => {
    const vpn = integrationSchema.parse({ id: "vpn", type: "gluetun", url: "http://gluetun.lan:8000" });
    expect(integrationPayload({ ...vpn, guards: "qb" }).guards).toBe("qb");
    expect(integrationPayload({ ...vpn, guards: false }).guards).toBe(false);
    expect("guards" in integrationPayload(vpn)).toBe(false);
    expect("guards" in integrationPayload({ ...nas, guards: "qb" })).toBe(false);
  });

  it("keeps where a Docker host's ports are reached only for Docker, and only when named (#650)", () => {
    const docker = integrationSchema.parse({ id: "box", type: "docker", url: "http://socket-proxy:2375" });
    expect(integrationPayload({ ...docker, portsHost: " 192.168.1.10 " }).portsHost).toBe("192.168.1.10");
    expect("portsHost" in integrationPayload({ ...docker, portsHost: "  " })).toBe(false);
    expect("portsHost" in integrationPayload({ ...nas, portsHost: "192.168.1.10" })).toBe(false);
  });

  // #723: Wi-Fi cameras that come and go turned UniFi's ring red.
  it("keeps the devices UniFi may have offline only for UniFi, and only past none", () => {
    const unifi = integrationSchema.parse({ id: "unifi", type: "unifi", url: "https://unifi.lan", username: "u", password: "p" });
    expect(integrationPayload({ ...unifi, offlineAllowed: 3 }).offlineAllowed).toBe(3);
    expect("offlineAllowed" in integrationPayload({ ...unifi, offlineAllowed: 0 })).toBe(false);
    expect("offlineAllowed" in integrationPayload({ ...nas, offlineAllowed: 3 })).toBe(false);
    // Stored leniently: a count that isn't one is none.
    expect(integrationSchema.parse({ ...unifi, offlineAllowed: -1 }).offlineAllowed).toBeUndefined();
    expect(integrationSchema.parse({ ...unifi, offlineAllowed: "a few" }).offlineAllowed).toBeUndefined();
    expect(integrationSchema.parse({ ...unifi, offlineAllowed: 12 }).offlineAllowed).toBe(12);
    // Its Dashboard section says so.
    expect(integrationSummaries({ ...unifi, offlineAllowed: 3 }, ["Home"]).dashboard).toBe("3 allowed offline · On Home");
    expect(integrationSummaries(unifi, ["Home"]).dashboard).toBe("On Home");
  });

  it("wants an address of a new one, and a real one of any", () => {
    expect(validateIntegration(blankIntegration("sonarr"), true)).toBe("It needs the service's address.");
    // One already stored may have none yet: it shows as not connected.
    expect(validateIntegration(blankIntegration("sonarr"), false)).toBeNull();
    expect(validateIntegration({ ...nas, url: "nas.lan" }, false)).toBe("The address has to start with http:// or https://.");
    expect(validateIntegration({ ...nas, url: "ftp://nas.lan" }, false)).toBe("The address has to start with http:// or https://.");
    expect(validateIntegration(nas, true)).toBeNull();
    // A field can name an environment variable instead.
    expect(validateIntegration({ ...nas, url: "${NAS_URL}" }, true)).toBeNull();
  });

  it("gives a new one its type's id while that is free, else one of its own", () => {
    expect(newIntegrationId("sonarr", ["radarr"], "ab12cd")).toBe("sonarr");
    expect(newIntegrationId("sonarr", ["sonarr"], "ab12cd")).toBe("sonarr-ab12cd");
  });

  it("never shows a stored secret, and an emptied field stands for it", () => {
    expect(shownSecret(SECRET_PLACEHOLDER)).toBe("");
    expect(shownSecret("typed")).toBe("typed");
    expect(typedSecret("", true)).toBe(SECRET_PLACEHOLDER);
    expect(typedSecret("", false)).toBe("");
    expect(typedSecret("new", true)).toBe("new");
    // Once stored, what was typed is held as the placeholder; a variable's
    // name is not a secret and stays.
    expect(asStored({ ...nas, apiKey: "typed", password: "" })).toMatchObject({ apiKey: SECRET_PLACEHOLDER, password: "" });
    expect(asStored({ ...nas, apiKey: "${NAS_KEY}" }).apiKey).toBe("${NAS_KEY}");
  });

  it("names the boards that show its tile", () => {
    const config = configSchema.parse({
      widgets: [{ id: "tile", type: "integration", integration: "nas" }],
      boards: [
        { id: "home", name: "Home", layout: { sections: [{ widget: "tile" }] } },
        { id: "infra", name: "Infra", layout: { sections: [] } },
      ],
    });
    expect(boardsShowing("nas", config.widgets, config.boards)).toEqual(["Home"]);
    expect(boardsShowing("other", config.widgets, config.boards)).toEqual([]);
  });

  it("says for every board whether it shows the tile, not counting a hidden one (#588)", () => {
    const config = configSchema.parse({
      widgets: [
        { id: "tile", type: "integration", integration: "nas" },
        { id: "other", type: "integration", integration: "plex" },
      ],
      boards: [
        { id: "home", name: "Home", layout: { sections: [{ widget: "tile" }] } },
        { id: "infra", name: "Infra", layout: { sections: [{ widget: "tile", hidden: true }, { widget: "other" }] } },
      ],
    });
    expect(tilesOf("nas", config.widgets).map((w) => w.id)).toEqual(["tile"]);
    expect(tileBoards("nas", config.widgets, config.boards)).toEqual([
      { id: "home", name: "Home", shown: true, who: "admin", wall: false, shared: false },
      { id: "infra", name: "Infra", shown: false, who: "admin", wall: false, shared: false },
    ]);
    expect(boardsShowing("nas", config.widgets, config.boards)).toEqual(["Home"]);
  });

  // #1491: "On no board", with a card of its sensors on several.
  it("says which boards have a card of its sensors", () => {
    const config = configSchema.parse({
      widgets: [
        { id: "house", type: "sensors", integration: "ha", entities: [{ id: "sensor.a" }] },
        { id: "bare", type: "sensors", integration: "ha" },
        { id: "other", type: "sensors", integration: "ha-2", entities: [{ id: "sensor.a" }] },
      ],
      boards: [
        { id: "home", name: "Home", layout: { sections: [{ widget: "house" }] } },
        { id: "hall", name: "Hall", layout: { sections: [{ widget: "house" }] } },
        { id: "den", name: "Den", layout: { sections: [{ widget: "house", hidden: true }, { widget: "bare" }, { widget: "other" }] } },
      ],
    });
    const on = boardsWithSensors("ha", config.widgets, config.boards);
    expect(on).toEqual(["Home", "Hall"]);
    const ha = integrationSchema.parse({ id: "ha", type: "homeassistant", url: "http://ha.lan" });
    expect(integrationSummaries(ha, [], on).dashboard).toBe("Sensors on Home, Hall");
    expect(integrationSummaries(ha, ["Den"], on).dashboard).toBe("On Den · Sensors on Home, Hall");
  });

  // #1181: a Members tile switched on for a wall screen, which showed nothing.
  it("says who gets the tile on each board, and when a wall screen won't show it", () => {
    const config = configSchema.parse({
      widgets: [{ id: "tile", type: "integration", integration: "plex", visibility: "members" }],
      boards: [
        { id: "home", name: "Home", layout: { sections: [{ widget: "tile" }] } },
        { id: "kitchen", name: "Kitchen", kiosk: "ambient", layout: { sections: [] } },
      ],
    });
    const [home, kitchen] = tileBoards("plex", config.widgets, config.boards);
    expect(home).toMatchObject({ shown: true, who: "members", wall: false });
    expect(kitchen).toMatchObject({ shown: false, who: "members", wall: true });
    expect(tileReach(home.who, home.wall)).toBe("Members and admins see it.");
    expect(tileReach(kitchen.who, kitchen.wall)).toMatch(/wall screen is signed out, so it won't show there unless Who sees it is Everyone/);
    expect(tileReach("public", true)).toBe("Everyone sees it.");
    expect(tileReach("admin", false)).toBe("Only admins see it.");
    // #1178's try-out: "Everyone sees it." on a private board.
    expect(tileReach("public", false, true)).toBe("Those this board is shared with see it.");
    expect(tileReach("admin", false, true)).toBe("Only admins see it.");
    // #1183: set to Everyone, and nobody has what it takes to see.
    expect(tileReach("public", false, false, "members")).toBe("Members and admins see it.");
    expect(tileReach("public", false, true, "groups")).toBe("Only admins and the groups with Counts and states see it.");
    expect(tileReach("members", false, false, "admins")).toBe("Only admins see it.");
    expect(tileReach("public", true, false, "members")).toBe(
      "Members and admins see it. Its wall screen is signed out, so it won't show there unless Everyone has Counts and states, under Permissions."
    );
  });

  it("gives each section a line on what it holds", () => {
    const s = integrationSummaries({ ...nas, alertOn: ["pool"] }, ["Home"]);
    expect(s.connection).toBe("nas.lan");
    expect(s.alerts).toMatch(/^1 of \d on$/);
    expect(s.dashboard).toBe("On Home");
    expect(integrationSummaries({ ...nas, alertOn: [] }, []).alerts).toBe("None on");
    expect(integrationSummaries({ ...nas, enabled: false }, []).connection).toBe("Turned off");
    const qb = integrationSchema.parse({ id: "qb", type: "qbittorrent", url: "http://q", allowActions: true });
    // Actions are on as the integration stores them (#1089).
    expect(integrationSummaries(qb, []).dashboard).toBe("Actions on · On no board");
    expect(integrationSummaries({ ...qb, allowActions: false }, []).dashboard).toBe("Read-only · On no board");
  });
});

// #704: every key hint gave ${SONARR_4K_KEY} as its example, naming the
// other Sonarr's variable on plain Sonarr's and on Seerr's.
describe("the example variable a credential's hint gives", () => {
  it("is named for the integration, led by its type when the name leaves the type out", () => {
    expect(envVariableExample("Sonarr 4K", "sonarr", "apiKey")).toBe("SONARR_4K_KEY");
    expect(envVariableExample("Sonarr", "sonarr", "apiKey")).toBe("SONARR_KEY");
    // #651's try-out: the site suggested ${PROXMOX_KEY} where the form says
    // this; the site's pages are now made with this same function.
    expect(envVariableExample("Proxmox VE", "proxmox", "apiKey")).toBe("PROXMOX_VE_KEY");
    expect(envVariableExample("Seerr", "seerr", "apiKey")).toBe("SEERR_KEY");
    expect(envVariableExample("Pi-hole", "pihole", "apiKey")).toBe("PI_HOLE_KEY");
    expect(envVariableExample("qBittorrent", "qbittorrent", "userPass")).toBe("QBITTORRENT_PASSWORD");
    expect(envVariableExample("Living-room Plex", "plex", "apiKey")).toBe("LIVING_ROOM_PLEX_KEY");
    expect(envVariableExample("Café NAS", "truenas", "apiKey")).toBe("TRUENAS_CAFE_NAS_KEY");
    expect(envVariableExample("📺", "jellyfin", "apiKey")).toBe("JELLYFIN_KEY");
    // #1159: one integration's read alike connecting and configuring.
    expect(envVariableExample("Node exporter", "nodeexporter", "userPass")).toBe("NODE_EXPORTER_PASSWORD");
    expect(envVariableExample("pve2", "nodeexporter", "userPass")).toBe("NODE_EXPORTER_PVE2_PASSWORD");
  });

  it("never names one of the app's own, which a field can't read", () => {
    expect(envVariableExample("Admin", "adguard", "userPass")).toBe("ADGUARD_HOME_ADMIN_PASSWORD");
  });
});

// #1409: where its Open leads, when that isn't its address or its app's.
describe("an integration's address to open", () => {
  const nas = { ...blankIntegration("truenas"), id: "nas", url: "https://nas.lan", apiKey: "k" };
  it("is kept trimmed, and left out when it's blank", () => {
    expect(integrationPayload({ ...nas, openUrl: " https://nas.example.com " }).openUrl).toBe("https://nas.example.com");
    expect("openUrl" in integrationPayload({ ...nas, openUrl: " " })).toBe(false);
  });
  it("takes a bare host, and stores it as an address", () => {
    expect(validateIntegration({ ...nas, openUrl: "nas.example.com" }, false)).toBeNull();
    expect(integrationPayload({ ...nas, openUrl: "nas.example.com" }).openUrl).toBe("http://nas.example.com");
    expect(validateIntegration({ ...nas, openUrl: "http://192.168.1.20 :80" }, false)).toBe("The address to open has a space in it.");
  });
  it("says which button it's for, and where that leads while it's empty", () => {
    const sonarr = { label: "Sonarr" };
    expect(openHint(sonarr, { url: "https://tv.example.com", app: "TV" })).toBe("Where Open Sonarr, on its page, leads. Empty opens your app TV, https://tv.example.com.");
    expect(openHint({ label: "Mealie" }, { url: "http://192.168.1.9:9925" })).toBe("Where Open Mealie, on its page, leads. Empty opens http://192.168.1.9:9925.");
    expect(openHint(sonarr, { url: "http://sonarr:8989" })).toBe("Where Open Sonarr, on its page, leads. Empty opens http://sonarr:8989, which your browser may not reach: give the address you open it at.");
    expect(openHint(sonarr, { url: "http://192.168.1.9:8989", twins: "Sonarr" })).toBe(
      "Where Open Sonarr, on its page, leads. Empty opens http://192.168.1.9:8989. More than one of your apps is called Sonarr, so it doesn't open any of them."
    );
    expect(openHint({ label: "Docker", noWebUi: true }, null)).toBe("Where Open Docker, on its page, leads. Empty, there's no such button: Docker has no website of its own.");
  });
  it("is asked of a new one whose address a browser may not reach, whatever its port", () => {
    for (const url of ["http://sonarr:8989", "http://sonarr", "http://sonarr:80", "https://sonarr"]) expect(asksWhereItOpens({ url }), url).toBe(true);
    expect(asksWhereItOpens({ url: "http://sonarr:8989", twins: "Sonarr" })).toBe(true);
    for (const url of ["http://sonarr.lan", "http://sonarr.lan:8989", "http://192.168.1.9:8989", "http://localhost:8989", "http://[::1]:8989"])
      expect(asksWhereItOpens({ url }), url).toBe(false);
    expect(asksWhereItOpens({ url: "http://sonarr:8989", app: "TV" })).toBe(false);
    expect(asksWhereItOpens(null)).toBe(false);
  });
  it("isn't asked of http://sonarr on the way to http://sonarr.lan", () => {
    expect(asksWhereItOpens({ url: "http://sonarr" }, [], true)).toBe(false);
    expect(asksWhereItOpens({ url: "http://sonarr:8989" }, [], true)).toBe(true);
  });
  it("isn't asked of a name this browser reaches", () => {
    expect(asksWhereItOpens({ url: "http://nas:8989" }, ["nas"])).toBe(false);
    expect(asksWhereItOpens({ url: "http://sonarr:8989" }, ["nas"])).toBe(true);
    expect(openHint({ label: "Sonarr" }, { url: "http://nas:8989" }, ["nas"])).toBe("Where Open Sonarr, on its page, leads. Empty opens http://nas:8989.");
  });
  it("has to be a web address, or name a variable", () => {
    expect(validateIntegration({ ...nas, openUrl: "ftp://nas" }, false)).toMatch(/^The address to open has to start with http/);
    expect(validateIntegration({ ...nas, openUrl: "${NAS_URL}" }, false)).toBeNull();
    expect(validateIntegration({ ...nas, openUrl: "https://nas.example.com" }, false)).toBeNull();
  });
});
