import { describe, it, expect, vi, afterEach } from "vitest";
import { log, hostOf, errorReason } from "./log";

// One line per event (lib/log.ts): the context renders as key=value pairs on
// that line, with every control character gone — a logged string may be a
// sender's (a webhook's event type), and an escape sequence would reach the
// terminal as is.
afterEach(() => {
  vi.restoreAllMocks();
});

describe("log", () => {
  it("renders the context on one line, controls and whitespace runs collapsed to a space", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    log.warn("something happened", { key: "a\u001b[31m\u0007b\r\n  c", n: 3, skip: undefined });
    expect(warn).toHaveBeenCalledTimes(1);
    const line = warn.mock.calls[0][0] as string;
    expect(line).toMatch(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z WARN  ctrlcenter: something happened key=a \[31m b c n=3$/);
    expect(line).not.toMatch(/\p{Cc}/u);
  });

  it("keeps the message's lines, and no other control character", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    log.warn("left out: a\u001b[31m.png\u009b2J\n  at line 3");
    expect(warn.mock.calls[0][0]).toMatch(/ctrlcenter: left out: a \[31m\.png 2J\n  at line 3$/);
  });

  it("logs a URL's host only, and names a timeout", () => {
    expect(hostOf("https://cal.example.com/private/abc.ics?token=secret")).toBe("cal.example.com");
    expect(hostOf("not a url")).toBe("(invalid url)");
    expect(errorReason(new DOMException("aborted", "AbortError"))).toBe("timeout");
    expect(errorReason(new Error("ECONNREFUSED"))).toBe("ECONNREFUSED");
    expect(errorReason("boom")).toBe("boom");
  });

  // #666: fetch's own "fetch failed" is replaced by the reason it wraps.
  it("says what fetch failed on", () => {
    const failed = (code: string) => Object.assign(new TypeError("fetch failed"), { cause: Object.assign(new Error(code), { code }) });
    expect(errorReason(failed("ECONNREFUSED"))).toBe("Connection refused");
    expect(errorReason(failed("CERT_HAS_EXPIRED"))).toBe("Certificate expired");
    expect(errorReason(failed("SOMETHING_NEW"))).toBe("fetch failed");
  });

  it("doesn't repeat the URL fetch couldn't parse, key and all (#402)", async () => {
    // undici quotes the whole input in its message. Parsing fails before any
    // network, so the real fetch is safe to call here.
    const e: unknown = await fetch("http://192.168.1.300:8181/api?apikey=SECRET").catch((x) => x);
    expect(e).toBeInstanceOf(TypeError);
    expect(errorReason(e)).toBe("Invalid URL");
  });

  it("says what fetch won't send, and what isn't JSON, without repeating either", async () => {
    // Turned down before any network, too.
    const why = async (url: string, headers?: Record<string, string>) => errorReason(await fetch(url, { headers }).catch((x: unknown) => x));
    expect(await why("http://sam:SECRET@service.test/api?apikey=SECRET")).toBe("A name and password can't be part of the address");
    expect(await why("http://service.test/api", { "X-Api-Key": "SEC\nRET" })).toBe("A key or a header has a character that can't be sent");
    expect(await why("http://service.test/api", { "SECRET key": "x" })).toBe("A key or a header has a character that can't be sent");
    const parsed = (text: string) => {
      try {
        return JSON.parse(text) as unknown;
      } catch (e) {
        return errorReason(e);
      }
    };
    expect(parsed("SECRET")).toBe("Not valid JSON");
    // Where in it is no one's secret.
    expect(parsed('{"a": 1 "b"}')).toMatch(/at position 8/);
  });
});
