import { afterEach, describe, expect, it, vi } from "vitest";
import { getGluetunSnapshot, mapGluetun, probeGluetun } from "./gluetun";

// Gluetun's control server (#205). Trailing slash on purpose: the client
// must trim it before joining paths.
const CFG = { url: "http://gluetun.local:8000/", apiKey: "key123" };

const IP = { public_ip: "203.0.113.42", region: "North Holland", country: "Netherlands", city: "Amsterdam", location: "52.37,4.89" };

// A dispatching fetch stub: `routes` maps a path to its JSON, or to a status
// code to fail with.
function stub(routes: Record<string, unknown>) {
  const fetchMock = vi.fn<typeof fetch>(async (input) => {
    const path = new URL(String(input)).pathname;
    const answer = routes[path];
    if (answer === undefined) return new Response("not found", { status: 404 });
    if (typeof answer === "number") return new Response("nope", { status: answer });
    return new Response(JSON.stringify(answer));
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
const paths = (fetchMock: ReturnType<typeof stub>) => fetchMock.mock.calls.map(([u]) => new URL(String(u)).pathname);

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("getGluetunSnapshot", () => {
  it("reads the tunnel, where it comes out and the forwarded port, with the key", async () => {
    const fetchMock = stub({ "/v1/vpn/status": { status: "running" }, "/v1/publicip/ip": IP, "/v1/portforward": { port: 51413 } });
    expect(await getGluetunSnapshot(CFG)).toEqual({
      tunnel: "running",
      publicIp: "203.0.113.42",
      location: "Amsterdam, Netherlands",
      forwardedPort: 51413,
    });
    for (const [url, init] of fetchMock.mock.calls) {
      expect(String(url).startsWith("http://gluetun.local:8000/v1/")).toBe(true);
      expect((init?.headers as Record<string, string>)["X-API-Key"]).toBe("key123");
    }
  });

  it("sends no key header to a Gluetun set up without one", async () => {
    const fetchMock = stub({ "/v1/vpn/status": { status: "running" } });
    await getGluetunSnapshot({ ...CFG, apiKey: " " });
    expect(fetchMock.mock.calls.every(([, init]) => !("X-API-Key" in ((init?.headers as object) ?? {})))).toBe(true);
  });

  it("does without the address and the port when the key's role doesn't list them", async () => {
    stub({ "/v1/vpn/status": { status: "running" }, "/v1/publicip/ip": 401, "/v1/portforward": 403 });
    expect(await getGluetunSnapshot(CFG)).toEqual({ tunnel: "running", publicIp: null, location: null, forwardedPort: null, portUnread: "refused" });
  });

  it("tells a port that couldn't be read from none that's forwarded", async () => {
    const read = async (answer: unknown) => {
      stub({ "/v1/vpn/status": { status: "running" }, "/v1/portforward": answer });
      return (await getGluetunSnapshot(CFG)).portUnread;
    };
    expect([await read({ port: 0 }), await read(401), await read(500), await read(undefined)]).toEqual([undefined, "refused", "failed", "failed"]);
    const fetchMock = stub({ "/v1/vpn/status": { status: "running" } });
    const answer = fetchMock.getMockImplementation()!;
    fetchMock.mockImplementation(async (input, init) => (String(input).endsWith("/portforward") ? Promise.reject(new DOMException("late", "AbortError")) : answer(input, init)));
    expect((await getGluetunSnapshot(CFG)).portUnread).toBe("failed");
  });

  it("falls back to the routes an older Gluetun has", async () => {
    const fetchMock = stub({ "/v1/openvpn/status": { status: "running" }, "/v1/openvpn/portforwarded": { port: 4242 } });
    expect(await getGluetunSnapshot(CFG)).toMatchObject({ tunnel: "running", forwardedPort: 4242 });
    expect(paths(fetchMock)).toEqual(expect.arrayContaining(["/v1/vpn/status", "/v1/openvpn/status", "/v1/portforward", "/v1/openvpn/portforwarded"]));
  });

  it("says what to check when the key isn't allowed the status", async () => {
    stub({ "/v1/vpn/status": 401 });
    await expect(getGluetunSnapshot(CFG)).rejects.toThrow(/Not allowed: check the API key/);
    stub({ "/v1/vpn/status": 500 });
    await expect(getGluetunSnapshot(CFG)).rejects.toThrow("HTTP 500");
  });
});

describe("mapGluetun", () => {
  it("reads a stopped tunnel as down, with no address", () => {
    expect(mapGluetun({ status: "stopped" }, { public_ip: "" }, { port: 0 })).toEqual({
      tunnel: "stopped",
      publicIp: null,
      location: null,
      forwardedPort: null,
    });
  });

  it("takes a status it doesn't know as unknown, which is not up", () => {
    expect(mapGluetun({ status: "starting" }, null, null).tunnel).toBe("unknown");
    expect(mapGluetun({}, null, null).tunnel).toBe("unknown");
    expect(mapGluetun({ status: "RUNNING" }, null, null).tunnel).toBe("running");
  });

  it("names the place by city or region, then country, and only beside an address", () => {
    expect(mapGluetun({ status: "running" }, { public_ip: "198.51.100.7", region: "Bavaria", country: "Germany" }, null).location).toBe(
      "Bavaria, Germany"
    );
    expect(mapGluetun({ status: "running" }, { public_ip: "198.51.100.7" }, null).location).toBeNull();
    expect(mapGluetun({ status: "running" }, { city: "Nowhere" }, null).location).toBeNull();
  });

  it("reads the forwarded port from either shape, and only a real port", () => {
    expect(mapGluetun({ status: "running" }, null, { ports: [5914, 5915] }).forwardedPort).toBe(5914);
    // All of several, as 3.41 sends them beside the first (#802).
    expect(mapGluetun({ status: "running" }, null, { port: 5914, ports: [5914, 5915] })).toMatchObject({ forwardedPort: 5914, forwardedPorts: [5914, 5915] });
    expect(mapGluetun({ status: "running" }, null, { port: 5914, ports: [5914] })).not.toHaveProperty("forwardedPorts");
    expect(mapGluetun({ status: "running" }, null, { port: 0, ports: [] }).forwardedPort).toBeNull();
    expect(mapGluetun({ status: "running" }, null, { port: 70000 }).forwardedPort).toBeNull();
    expect(mapGluetun({ status: "running" }, null, { port: "5914" }).forwardedPort).toBeNull();
  });
});

describe("probeGluetun", () => {
  it("names what answered, and the tunnel's state", async () => {
    stub({ "/v1/vpn/status": { status: "running" } });
    expect(await probeGluetun(CFG)).toEqual({ ok: true, detail: "Gluetun, tunnel running" });
  });

  it("doubts an address that answers something else", async () => {
    stub({ "/v1/vpn/status": { hello: "world" } });
    expect(await probeGluetun(CFG)).toEqual({ ok: false, error: "Is the URL a Gluetun control server?" });
  });
});
