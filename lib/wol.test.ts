import { describe, it, expect } from "vitest";
import { magicPacket } from "./wol";
import { isIpv4, normalizeMac } from "./mac";

// Wake-on-LAN (#546).
describe("normalizeMac", () => {
  it("stores a MAC address one way, however it was typed", () => {
    for (const typed of ["AA:BB:CC:DD:EE:FF", "aa-bb-cc-dd-ee-ff", "aabb.ccdd.eeff", " aabbccddeeff "]) {
      expect(normalizeMac(typed)).toBe("aa:bb:cc:dd:ee:ff");
    }
    expect(normalizeMac("not a mac")).toBe("not a mac");
  });

  it("knows a broadcast address", () => {
    expect(isIpv4("192.168.1.255")).toBe(true);
    expect(isIpv4("255.255.255.255")).toBe(true);
    expect(isIpv4("192.168.1.256")).toBe(false);
    expect(isIpv4("nas.lan")).toBe(false);
  });
});

describe("magicPacket", () => {
  it("is six 0xff bytes, then the MAC address sixteen times", () => {
    const p = magicPacket("aa:bb:cc:dd:ee:ff");
    expect(p).toHaveLength(102);
    expect([...p.subarray(0, 6)]).toEqual([255, 255, 255, 255, 255, 255]);
    for (let i = 0; i < 16; i++) expect(p.subarray(6 + i * 6, 12 + i * 6).toString("hex")).toBe("aabbccddeeff");
    expect(() => magicPacket("nope")).toThrow();
  });
});
