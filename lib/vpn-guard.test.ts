import { describe, it, expect } from "vitest";
import { guardVerdict, portReaches, sameAddress } from "./vpn-guard";
import type { GluetunSnapshot, GuardedClient } from "./services/gluetun";

// The VPN guard's verdict (#205): a qBittorrent that looks healthy while its
// VPN is down, or while it reaches the internet some other way.
const VPN = "203.0.113.42";
const HOME = "198.51.100.7";
const client = (over: Partial<GuardedClient> = {}): GuardedClient => ({
  id: "qb",
  label: "qBittorrent",
  transferring: true,
  active: 3,
  address: { v4: VPN, v6: null },
  ...over,
});
const snap = (over: Partial<GluetunSnapshot> = {}): GluetunSnapshot => ({
  tunnel: "running",
  publicIp: VPN,
  location: "Amsterdam, Netherlands",
  forwardedPort: null,
  ...over,
});

describe("sameAddress", () => {
  it("compares the client's address with the tunnel's, of the same kind", () => {
    expect(sameAddress(snap({ guarding: client() }))).toBe(true);
    expect(sameAddress(snap({ guarding: client({ address: { v4: HOME, v6: null } }) }))).toBe(false);
    const v6 = snap({ publicIp: "2001:DB8::42", guarding: client({ address: { v4: HOME, v6: "2001:db8::42" } }) });
    expect(sameAddress(v6)).toBe(true);
  });

  it("can't tell when either side has nothing to compare", () => {
    expect(sameAddress(snap())).toBeNull();
    expect(sameAddress(snap({ guarding: client({ address: null }) }))).toBeNull();
    expect(sameAddress(snap({ publicIp: null, guarding: client() }))).toBeNull();
    // The client only knows its IPv6 address, the tunnel its IPv4 one.
    expect(sameAddress(snap({ guarding: client({ address: { v4: null, v6: "2001:db8::1" } }) }))).toBeNull();
  });
});

// #802: the usual reason others can't connect to a torrent client.
describe("portReaches", () => {
  const port = (listensOn: GuardedClient["listensOn"], over: Partial<GluetunSnapshot> = {}) => portReaches(snap({ forwardedPort: 51413, guarding: client({ listensOn }), ...over }));

  it("says whether the port it listens on is forwarded", () => {
    expect(port(51413)).toBe(true);
    expect(port(6881)).toBe(false);
    expect(port("random")).toBe(false);
    expect(port(5915, { forwardedPorts: [51413, 5915] })).toBe(true);
  });

  it("can't tell without both, or while the tunnel is down", () => {
    expect(port(null)).toBeNull();
    expect(port(undefined)).toBeNull();
    expect(port(6881, { forwardedPort: null })).toBeNull();
    expect(port(6881, { tunnel: "stopped" })).toBeNull();
    expect(port(6881, { guarding: undefined })).toBeNull();
  });

  it("is nothing the guard is about", () => {
    expect(guardVerdict(snap({ forwardedPort: 51413, guarding: client({ listensOn: 6881 }) })).level).toBe("ok");
  });
});

describe("guardVerdict", () => {
  it("is fine while the client comes out at the VPN's address", () => {
    expect(guardVerdict(snap({ guarding: client() }))).toMatchObject({
      level: "ok",
      headline: "Tunnel up",
      detail: "qBittorrent comes out at the VPN's address.",
      exposed: false,
      unguarded: false,
      compared: true,
    });
  });

  it("is fine with nothing behind it, or a client that doesn't say where it is", () => {
    expect(guardVerdict(snap())).toMatchObject({ level: "ok", detail: "The VPN is connected.", compared: false });
    const silent = guardVerdict(snap({ guarding: client({ address: null }) }));
    expect(silent.level).toBe("ok");
    expect(silent.compared).toBe(false);
    expect(silent.detail).toMatch(/can't be compared/);
  });

  it("is broken when the client moves data from another address", () => {
    expect(guardVerdict(snap({ guarding: client({ address: { v4: HOME, v6: null } }) }))).toMatchObject({
      level: "bad",
      exposed: true,
      detail: "qBittorrent is moving data from an address that isn't the VPN's.",
    });
  });

  it("only asks for a look when the address differs but nothing is moving", () => {
    const idle = guardVerdict(snap({ guarding: client({ address: { v4: HOME, v6: null }, transferring: false }) }));
    expect(idle).toMatchObject({ level: "warn", exposed: false });
    expect(idle.detail).toMatch(/may be out of date/);
  });

  it("is broken while the tunnel is down, loudest when the client is still moving data", () => {
    expect(guardVerdict(snap({ tunnel: "stopped", publicIp: null, guarding: client() }))).toMatchObject({
      level: "bad",
      headline: "Tunnel down",
      detail: "qBittorrent is moving data while the VPN is down.",
      unguarded: true,
    });
    expect(guardVerdict(snap({ tunnel: "stopped", publicIp: null, guarding: client({ transferring: false }) }))).toMatchObject({
      level: "bad",
      unguarded: false,
      detail: "qBittorrent has no way out until it is back.",
    });
    expect(guardVerdict(snap({ tunnel: "stopped", publicIp: null }))).toMatchObject({ level: "bad", unguarded: false });
    expect(guardVerdict(snap({ tunnel: "unknown" })).headline).toBe("Tunnel state unknown");
  });
});
