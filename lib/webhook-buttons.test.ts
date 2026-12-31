import { describe, it, expect, vi } from "vitest";
import { runWebhookButton } from "./webhook-buttons";

// Sending an outbound button (#546).
const button = (over: Partial<Parameters<typeof runWebhookButton>[0]> = {}) => ({
  id: "b",
  name: "Goodnight",
  method: "POST" as const,
  url: "https://ha.lan/api/webhook/abc",
  body: "",
  confirm: false,
  ...over,
});

describe("runWebhookButton", () => {
  it("sends its method to its address, JSON as JSON and text as text, and reports the status", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    expect(await runWebhookButton(button({ body: '{"scene":"night"}' }), fetchImpl as unknown as typeof fetch)).toEqual({ ok: true, status: 204 });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("https://ha.lan/api/webhook/abc");
    expect(init).toMatchObject({ method: "POST", body: '{"scene":"night"}', headers: { "Content-Type": "application/json" } });
    await runWebhookButton(button({ body: "lights off" }), fetchImpl as unknown as typeof fetch);
    expect((fetchImpl.mock.calls[1] as unknown as [URL, RequestInit])[1].headers).toEqual({ "Content-Type": "text/plain; charset=utf-8" });
  });

  it("reads an address given as an environment reference (#656)", async () => {
    vi.stubEnv("HA_GOODNIGHT", "https://ha.lan/api/webhook/xyz");
    try {
      const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
      expect(await runWebhookButton(button({ url: "${HA_GOODNIGHT}" }), fetchImpl as unknown as typeof fetch)).toEqual({ ok: true, status: 200 });
      expect(String((fetchImpl.mock.calls[0] as unknown as [URL])[0])).toBe("https://ha.lan/api/webhook/xyz");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("isn't sent without a variable its address names, and says which", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 200 }));
    expect(await runWebhookButton(button({ url: "https://ha.lan/hook?k=${LIGHTS_TOKEN}" }), fetchImpl as unknown as typeof fetch)).toEqual({
      ok: false,
      error: "LIGHTS_TOKEN in its address isn't set: give it to CtrlCenter's container",
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends a GET, and an empty body, with none", async () => {
    const fetchImpl = vi.fn(async () => new Response("ok"));
    await runWebhookButton(button({ method: "GET", body: "ignored" }), fetchImpl as unknown as typeof fetch);
    await runWebhookButton(button({ body: "  " }), fetchImpl as unknown as typeof fetch);
    for (const [, init] of fetchImpl.mock.calls as unknown as [URL, RequestInit][]) expect(init.body).toBeUndefined();
  });

  it("says what went wrong: an answer that isn't a success, an address that isn't one", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 500 }));
    expect(await runWebhookButton(button(), fetchImpl as unknown as typeof fetch)).toEqual({ ok: false, error: "HTTP 500" });
    expect(await runWebhookButton(button({ url: "" }), fetchImpl as unknown as typeof fetch)).toEqual({ ok: false, error: "Its address isn't set, or isn't one" });
    expect(await runWebhookButton(button({ url: "ftp://x.lan" }), fetchImpl as unknown as typeof fetch)).toEqual({ ok: false, error: "Its address must start with http:// or https://" });
    const failing = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await runWebhookButton(button(), failing as unknown as typeof fetch)).toMatchObject({ ok: false, error: expect.stringMatching(/^Couldn't reach it/) });
  });
});
