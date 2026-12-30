import { describe, it, expect } from "vitest";
import { SERVICE_IDS, SERVICE_META, alertAfterMinutes, alertOverCount, guardedBy, keepNumberedNames, servicesByGroup, tileChoices, type ServiceId } from "./ids";

// The catalog's own rules (#205, #540).
const of = (id: string, type: ServiceId) => ({ id, type });
const list = [of("sonarr", "sonarr"), of("qb", "qbittorrent"), of("qb-2", "qbittorrent"), of("vpn", "gluetun")];

describe("what an integration stands guard over (#205)", () => {
  it("is the first of the guarded type when it names none", () => {
    expect(guardedBy({ type: "gluetun" }, list)?.id).toBe("qb");
  });

  it("is the one it names, when that is of the guarded type", () => {
    expect(guardedBy({ type: "gluetun", guards: "qb-2" }, list)?.id).toBe("qb-2");
    // Named, but another type or gone: nothing, not the first one instead.
    expect(guardedBy({ type: "gluetun", guards: "sonarr" }, list)).toBeNull();
    expect(guardedBy({ type: "gluetun", guards: "removed" }, list)).toBeNull();
  });

  it("is nothing when it says so, when there is none to guard, or for a type that guards nothing", () => {
    expect(guardedBy({ type: "gluetun", guards: false }, list)).toBeNull();
    expect(guardedBy({ type: "gluetun" }, [of("vpn", "gluetun")])).toBeNull();
    expect(guardedBy({ type: "sonarr", guards: "qb" }, list)).toBeNull();
  });

  it("only ever names a type that exists", () => {
    for (const type of SERVICE_IDS) {
      const guards = SERVICE_META[type].guards;
      if (guards) expect(SERVICE_IDS).toContain(guards);
    }
  });
});

describe("how long a condition waits (#540)", () => {
  it("is the type's own time, what the admin set within its limits, or nothing for one that isn't about time", () => {
    expect(alertAfterMinutes({ type: "qbittorrent" }, "stalled")).toBe(30);
    expect(alertAfterMinutes({ type: "qbittorrent", alertAfter: { stalled: 90 } }, "stalled")).toBe(90);
    expect(alertAfterMinutes({ type: "qbittorrent", alertAfter: { stalled: 100000 } }, "stalled")).toBe(1440);
    expect(alertAfterMinutes({ type: "gluetun" }, "leak")).toBe(5);
    expect(alertAfterMinutes({ type: "gluetun", alertAfter: { tunnel: 9 } }, "tunnel")).toBe(0);
    expect(alertAfterMinutes({ type: "truenas" }, "pool")).toBe(0);
  });

  it("counts past the type's own number, or what the admin set within its limits (#1443)", () => {
    expect(alertOverCount({ type: "seerr" }, "waiting")).toBe(5);
    expect(alertOverCount({ type: "seerr", alertOver: { waiting: 0 } }, "waiting")).toBe(0);
    expect(alertOverCount({ type: "seerr", alertOver: { waiting: 9999 } }, "waiting")).toBe(500);
    expect(alertOverCount({ type: "truenas" }, "pool")).toBe(0);
  });

  it("gives every condition about time limits its own time fits", () => {
    for (const type of SERVICE_IDS)
      for (const c of SERVICE_META[type].alertConditions ?? [])
        if (c.after) {
          expect(c.after.min).toBeLessThanOrEqual(c.after.minutes);
          expect(c.after.minutes).toBeLessThanOrEqual(c.after.max);
        }
  });
});

// #916: renaming the first of two unnamed ones made the second take its
// name, so a second rename meant for it hit the other.
describe("keepNumberedNames", () => {
  const abs = (id: string, name = "") => ({ id, type: "audiobookshelf" as const, name });
  it("gives one a rename would renumber the name it had", () => {
    const before = [abs("a"), abs("b"), abs("c")];
    expect(keepNumberedNames(before, [abs("a", "Books"), abs("b"), abs("c")]).map((i) => i.name)).toEqual(["Books", "Audiobookshelf 2", "Audiobookshelf 3"]);
  });
  it("leaves one given a name in the same change, and what no rename moved", () => {
    const before = [abs("a"), abs("b")];
    expect(keepNumberedNames(before, [abs("a", "Books"), abs("b", "Talks")]).map((i) => i.name)).toEqual(["Books", "Talks"]);
    // A removal numbers as ever.
    expect(keepNumberedNames(before, [abs("b")]).map((i) => i.name)).toEqual([""]);
    expect(keepNumberedNames(before, before)).toEqual(before);
  });
});

// The integrations as a tile's editor lists them, in Admin → Boards &
// widgets and a board's edit mode alike (#916, #1165).
describe("tileChoices", () => {
  it("says which is a lighter one, which tells members what's playing, which counts its health and which can be a list", () => {
    const named = (id: string, type: ServiceId, name = "") => ({ id, type, name });
    expect(tileChoices([named("plex", "plex"), named("tv", "tautulli", "TV"), named("photos", "immich"), named("s", "sonarr"), named("e", "emby")])).toEqual([
      { id: "plex", type: "plex", label: "Plex", lite: undefined, plays: true, health: false, lists: true },
      { id: "tv", type: "tautulli", label: "TV", lite: undefined, plays: true, health: false, lists: true },
      { id: "photos", type: "immich", label: "Immich", lite: true, plays: false, health: false, lists: false },
      { id: "s", type: "sonarr", label: "Sonarr", lite: undefined, plays: false, health: true, lists: true },
      { id: "e", type: "emby", label: "Emby", lite: true, plays: true, health: false, lists: true },
    ]);
  });
});

describe("servicesByGroup (#876, #1159)", () => {
  it("lists every type once, each group's full integrations first, then its lighter ones, each by name", () => {
    const groups = servicesByGroup();
    expect(groups.flatMap((g) => g.types).sort()).toEqual([...SERVICE_IDS].sort());
    const named = (types: ServiceId[]) => types.map((t) => SERVICE_META[t].label);
    const byName = (labels: string[]) =>
      [...labels].sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
    for (const { types } of groups) {
      const full = types.filter((t) => !SERVICE_META[t].lite);
      const lite = types.filter((t) => SERVICE_META[t].lite);
      expect(types).toEqual([...full, ...lite]);
      expect(named(full)).toEqual(byName(named(full)));
      expect(named(lite)).toEqual(byName(named(lite)));
    }
    const downloads = groups.find((g) => g.group === "Downloads")!.types;
    expect(downloads.indexOf("autobrr")).toBeLessThan(downloads.indexOf("bazarr"));
  });
});
