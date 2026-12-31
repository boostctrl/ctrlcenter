import { describe, it, expect, vi, afterEach } from "vitest";
import { saveSettingsPatch } from "./settingsApi";
import { Unreached } from "./unreached";

afterEach(() => vi.unstubAllGlobals());

describe("saveSettingsPatch", () => {
  it("PUTs just the patch to /api/settings", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetchMock);
    await saveSettingsPatch({ title: "Dash" }, { keepalive: true });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/settings");
    expect(init?.method).toBe("PUT");
    expect(init?.keepalive).toBe(true);
    expect(JSON.parse(String(init?.body))).toEqual({ title: "Dash" });
  });

  it("throws the API's error message when it sends one", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>(async () =>
        Response.json({ error: "Theme name taken" }, { status: 400 })
      )
    );
    await expect(saveSettingsPatch({ title: "x" }, { fallback: "nope" })).rejects.toThrow(
      "Theme name taken"
    );
  });

  it("falls back to the caller's message otherwise, network failures included", async () => {
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response("", { status: 500 })));
    await expect(saveSettingsPatch({ title: "x" }, { fallback: "Failed to save layout" })).rejects.toThrow(
      "Failed to save layout"
    );
    vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => { throw new TypeError("Failed to fetch"); }));
    await expect(saveSettingsPatch({ title: "x" }, { fallback: "Couldn't set the site theme." })).rejects.toThrow(
      "Couldn't set the site theme."
    );
  });

  it("tells a save that never reached CtrlCenter from one it turned down", async () => {
    const thrown = async (answer: () => Response) => {
      vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => answer()));
      return saveSettingsPatch({ title: "x" }).catch((e: unknown) => e);
    };
    for (const status of [404, 502, 503, 504]) expect(await thrown(() => new Response("<html>nginx</html>", { status }))).toBeInstanceOf(Unreached);
    expect(await thrown(() => { throw new TypeError("Failed to fetch"); })).toBeInstanceOf(Unreached);
    for (const answer of [() => new Response("", { status: 500 }), () => Response.json({ error: "The disk is full" }, { status: 503 })])
      expect(await thrown(answer)).not.toBeInstanceOf(Unreached);
  });
});
