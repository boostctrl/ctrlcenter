import { describe, it, expect } from "vitest";
import { isIpAddress, passkeyObstacle } from "./passkey-obstacles";

// Why a passkey can't be made or used from where the page is (#573): each
// reason named, in the order a person would have to fix them.
const fine = { secure: true, supported: true, host: "home.example.com", expectedOrigin: "https://home.example.com", origin: "https://home.example.com" };

describe("passkeyObstacle", () => {
  it("finds nothing in the way at a domain over HTTPS", () => {
    expect(passkeyObstacle(fine)).toBeNull();
    // An origin not known on one side is no reason to refuse.
    expect(passkeyObstacle({ ...fine, origin: null })).toBeNull();
    expect(passkeyObstacle({ ...fine, expectedOrigin: undefined })).toBeNull();
  });

  it("blames plain http, not the browser, when the page isn't a secure context", () => {
    // Browsers hide WebAuthn there, so it reads as unsupported too.
    const reason = passkeyObstacle({ ...fine, secure: false, supported: false });
    expect(reason).toMatch(/need HTTPS/);
    expect(reason).not.toMatch(/browser can't/);
  });

  it("names an IP address, which WebAuthn never takes", () => {
    expect(passkeyObstacle({ ...fine, host: "192.168.1.10" })).toMatch(/domain name.*192\.168\.1\.10, an IP address/);
    expect(passkeyObstacle({ ...fine, host: "[::1]" })).toMatch(/IP address/);
  });

  it("names both origins and the proxy headers when they differ", () => {
    const reason = passkeyObstacle({ ...fine, expectedOrigin: "http://home.example.com" });
    expect(reason).toContain("https://home.example.com");
    expect(reason).toContain("http://home.example.com");
    expect(reason).toMatch(/X-Forwarded-Proto/);
  });

  it("says the browser can't only when the browser can't", () => {
    expect(passkeyObstacle({ ...fine, supported: false })).toBe("This browser can't make passkeys.");
    expect(passkeyObstacle({ ...fine, supported: false }, "use")).toBe("This browser can't use passkeys.");
  });

  it("speaks of signing in when that's what is being tried", () => {
    expect(passkeyObstacle({ ...fine, host: "10.0.0.2" }, "use")).toMatch(/to sign in with one/);
    expect(passkeyObstacle({ ...fine, host: "10.0.0.2" })).toMatch(/to add one/);
  });
});

describe("isIpAddress", () => {
  it("knows addresses from names", () => {
    expect(isIpAddress("127.0.0.1")).toBe(true);
    expect(isIpAddress("[fe80::1]")).toBe(true);
    expect(isIpAddress("localhost")).toBe(false);
    expect(isIpAddress("nas")).toBe(false);
    expect(isIpAddress("1password.example.com")).toBe(false);
  });
});
