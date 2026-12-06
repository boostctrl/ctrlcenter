import { describe, it, expect } from "vitest";
import { DNS_REASONS, failureReason } from "./check-failure";

// fetch (undici) wraps the reason as the cause of a bare "fetch failed".
const fetchFailed = (code: string) => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(`connect ${code} 10.0.0.9:443`), { code }) });

describe("failureReason (#666)", () => {
  it("names what went wrong from the error's code, through fetch's wrapper", () => {
    expect(failureReason(fetchFailed("ENOTFOUND"))).toBe("Name not found");
    expect(failureReason(fetchFailed("EAI_AGAIN"))).toBe("DNS server didn't answer");
    expect(failureReason(fetchFailed("ECONNREFUSED"))).toBe("Connection refused");
    expect(failureReason(fetchFailed("UND_ERR_CONNECT_TIMEOUT"))).toBe("Timed out connecting");
    expect(failureReason(fetchFailed("EHOSTUNREACH"))).toBe("Host unreachable");
    expect(failureReason(fetchFailed("DEPTH_ZERO_SELF_SIGNED_CERT"))).toBe("Certificate not trusted");
    expect(failureReason(fetchFailed("CERT_HAS_EXPIRED"))).toBe("Certificate expired");
    expect(failureReason(fetchFailed("ERR_TLS_CERT_ALTNAME_INVALID"))).toBe("Certificate is for another name");
    expect(failureReason(fetchFailed("ERR_SSL_WRONG_VERSION_NUMBER"))).toBe("TLS handshake failed");
  });

  it("names a port fetch won't use", () => {
    const bad = Object.assign(new TypeError("fetch failed"), { cause: new Error("bad port") });
    expect(failureReason(bad)).toBe("Port not allowed for HTTP");
  });

  it("reads a socket's error directly", () => {
    expect(failureReason(Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:22"), { code: "ECONNREFUSED" }))).toBe("Connection refused");
  });

  it("says how long a timeout waited, when it knows", () => {
    const abort = Object.assign(new Error("This operation was aborted"), { name: "AbortError" });
    expect(failureReason(abort, 5000)).toBe("Timed out after 5s");
    expect(failureReason(abort)).toBe("Timed out");
  });

  it("never passes on an error's own words", () => {
    expect(failureReason(new Error("connect to 10.0.0.9 failed: /etc/secret"))).toBeNull();
    expect(failureReason(fetchFailed("SOMETHING_ELSE"))).toBeNull();
    expect(failureReason("boom")).toBeNull();
    expect(failureReason(null)).toBeNull();
  });

  it("knows which reasons are about names", () => {
    expect(DNS_REASONS.has("Name not found")).toBe(true);
    expect(DNS_REASONS.has("Connection refused")).toBe(false);
  });
});
