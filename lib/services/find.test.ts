import { describe, expect, it } from "vitest";
import { LITE_IDS, MONITOR_GROUPS, SERVICE_IDS, SERVICE_META, servicesByGroup } from "./ids";
import { findServices, serviceNamed } from "./find";

// Connect a service's box (#1505).
const found = (query: string) => findServices(query).flatMap((g) => g.types);
const first = (query: string) => found(query)[0];

describe("finding a service to connect", () => {
  it("lists all of them, kind by kind, while nothing is typed", () => {
    for (const nothing of ["", "  ", "?!"]) expect(findServices(nothing)).toEqual(servicesByGroup());
    expect(findServices("").map((g) => g.group)).toEqual([...MONITOR_GROUPS]);
  });

  // The lighter ones are data files, so one can be added with nobody looking
  // at this list.
  it.each(LITE_IDS)("finds %s first by its name, however it's typed", (id) => {
    const { label } = SERVICE_META[id];
    for (const typed of [label, label.toLowerCase(), label.replaceAll(" ", ""), label.replace(/[^\p{L}\p{N}]+/gu, " "), id, ` ${label} `]) expect(first(typed), typed).toBe(id);
    // And before the whole of it is typed.
    expect(found(label.slice(0, 3)), label.slice(0, 3)).toContain(id);
  });

  it("finds every full one first by its name", () => {
    for (const id of SERVICE_IDS.filter((t) => !SERVICE_META[t].lite)) expect(first(SERVICE_META[id].label), id).toBe(id);
  });

  it("finds each by what the catalog says it is", () => {
    for (const id of SERVICE_IDS) expect(found(SERVICE_META[id].tagline), id).toContain(id);
  });

  it.each([
    ["ups", ["peanut"]],
    ["backup", ["peanut", "proxmox"]],
    ["dns", ["technitium", "adguard", "pihole"]],
    ["vpn", ["gluetun"]],
    ["reverse proxy", ["npm", "caddy", "traefik"]],
    ["nas", ["truenas", "unraid"]],
    ["speed test", ["speedtest"]],
    ["recipes", ["mealie"]],
    ["my photos", ["immich"]],
    ["wi-fi", ["unifi"]],
    ["whats up docker", ["wud"]],
  ])("finds what someone would mean by %s, and nothing else", (typed, ids) => {
    expect(found(typed)).toEqual(ids);
  });

  it("has the media servers first for a media server, and Docker's own for docker", () => {
    expect(found("media server").slice(0, 3).sort()).toEqual(["emby", "jellyfin", "plex"]);
    expect(first("docker")).toBe("docker");
    expect(found("docker")).toEqual(expect.arrayContaining(["portainer", "wud", "unraid"]));
    expect(found("arr")).toEqual(expect.arrayContaining(["sonarr", "radarr", "lidarr", "prowlarr", "bazarr"]));
  });

  it("has all of a kind by the kind's name", () => {
    for (const { group, types } of servicesByGroup()) expect(found(group), group).toEqual(expect.arrayContaining(types));
  });

  // "gro" picked Grafana, and "ups" is in Caddy's "upstreams".
  it("finds nothing for one that isn't there, nor by letters inside other words", () => {
    for (const typed of ["gro", "grocy", "vaultwarden", "home bridge", "printer", "synology", "家", "sonarr grocy"]) expect(findServices(typed), typed).toEqual([]);
    expect(found("ups")).not.toContain("caddy");
  });

  it("leaves out a kind with nothing in it, and has the likeliest one's first", () => {
    expect(findServices("rss").map((g) => g.group)).toEqual(["Household"]);
    expect(findServices("home").map((g) => g.group)).toEqual(["Smart home", "Network"]);
  });
});

describe("the service a search names", () => {
  it("is one whose whole name it is, and no other", () => {
    for (const id of SERVICE_IDS) expect(serviceNamed(SERVICE_META[id].label)).toBe(id);
    expect(serviceNamed("home assistant")).toBe("homeassistant");
    for (const typed of ["", "jelly", "dns", "sonarr api key"]) expect(serviceNamed(typed), typed).toBeNull();
  });
});
