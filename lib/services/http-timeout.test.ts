import { afterEach, describe, expect, it, vi } from "vitest";

const lookup = vi.fn();
vi.mock("node:dns/promises", () => ({ lookup: (...args: unknown[]) => lookup(...args) }));

const { serviceRequest, whyTimedOut } = await import("./http");

const coded = (code: string) => Object.assign(new Error(`getaddrinfo ${code} nas.lan`), { code });

// #1159: a host that doesn't exist said "✗ Timed out", as its name's lookup
// took longer to fail than the request waits.
describe("why a request timed out", () => {
  afterEach(() => {
    lookup.mockReset();
    vi.restoreAllMocks();
  });

  it("says a name that doesn't exist, or a lookup still unanswered", async () => {
    lookup.mockRejectedValue(coded("ENOTFOUND"));
    expect(await whyTimedOut("nas.lan")).toBe("Name not found");
    lookup.mockRejectedValue(coded("EAI_AGAIN"));
    expect(await whyTimedOut("nas.lan")).toBe("DNS server didn't answer");
    lookup.mockReturnValue(new Promise(() => {}));
    expect(await whyTimedOut("hangs.lan", 10)).toBe("DNS server didn't answer");
  });

  // The review: a lookup can't be called off, and a few hung ones hold
  // every thread Node looks names up on.
  it("asks once for a host while that's unanswered", async () => {
    let answer: (v: unknown) => void = () => {};
    lookup.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    expect(await Promise.all([whyTimedOut("slow.lan", 10), whyTimedOut("slow.lan", 10)])).toEqual(["DNS server didn't answer", "DNS server didn't answer"]);
    expect(await whyTimedOut("slow.lan", 10)).toBe("DNS server didn't answer");
    expect(lookup).toHaveBeenCalledTimes(1);
    answer({ address: "192.168.1.10", family: 4 });
    await new Promise((r) => setTimeout(r, 0));
    lookup.mockResolvedValue({ address: "192.168.1.10", family: 4 });
    expect(await whyTimedOut("slow.lan")).toBe("Timed out");
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("leaves it the service's when the name resolves, fails some other way, or is an address", async () => {
    lookup.mockResolvedValue({ address: "192.168.1.10", family: 4 });
    expect(await whyTimedOut("nas.lan")).toBe("Timed out");
    lookup.mockRejectedValue(coded("EBADFLAGS"));
    expect(await whyTimedOut("nas.lan")).toBe("Timed out");
    lookup.mockClear();
    expect(await whyTimedOut("192.168.1.10")).toBe("Timed out");
    expect(await whyTimedOut("[::1]")).toBe("Timed out");
    expect(lookup).not.toHaveBeenCalled();
  });

  it("is asked when nothing answered the request in time, not when its body was late", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    lookup.mockRejectedValue(coded("ENOTFOUND"));
    const abort = () => Object.assign(new Error("This operation was aborted"), { name: "AbortError" });
    vi.spyOn(globalThis, "fetch").mockRejectedValue(abort());
    await expect(serviceRequest("http://nas.lan:8096/")).rejects.toThrow("Name not found");
    const late = new ReadableStream({ start: (c) => c.error(abort()) });
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(late));
    await expect(serviceRequest("http://nas.lan:8096/")).rejects.toThrow("Timed out");
  });
});
