import { describe, it, expect } from "vitest";
import { SERVICE_IDS, SERVICE_META, alertAfterMinutes, guardedBy, type ServiceId } from "./ids";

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

  it("gives every condition about time limits its own time fits", () => {
    for (const type of SERVICE_IDS)
      for (const c of SERVICE_META[type].alertConditions ?? [])
        if (c.after) {
          expect(c.after.min).toBeLessThanOrEqual(c.after.minutes);
          expect(c.after.minutes).toBeLessThanOrEqual(c.after.max);
        }
  });
});
