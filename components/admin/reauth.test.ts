import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchConfirming, fetchWithReauth, registerReauthPrompt, requestReauth } from "./reauth";

// fetchWithReauth: a 403 asking for a confirmation, and a 401 from a session
// that ended (#399), both go through the dialog and retry once.
describe("fetchWithReauth", () => {
  afterEach(() => {
    registerReauthPrompt(null);
    vi.unstubAllGlobals();
  });

  it("asks to sign in again on a 401 and retries, keeping the request as it was", async () => {
    const prompt = vi.fn(async () => true);
    registerReauthPrompt(prompt);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: "Unauthorized" }, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const init = { method: "PUT", body: "{}" };
    const res = await fetchWithReauth("/api/settings", init);
    expect(res.status).toBe(200);
    expect(prompt).toHaveBeenCalledWith(false, "signin", {});
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]).toEqual(["/api/settings", init]);
  });

  it("hands back the 401 when the admin declines, and the 403 confirmation path is unchanged", async () => {
    const prompt = vi.fn(async () => false);
    registerReauthPrompt(prompt);
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ error: "Unauthorized" }, { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await fetchWithReauth("/api/settings")).status).toBe(401);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const confirm = vi.fn(async () => true);
    registerReauthPrompt(confirm);
    const second = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ error: "Confirm", reauthRequired: true, totpRequired: true }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal("fetch", second);
    expect((await fetchWithReauth("/api/config?secrets=1")).status).toBe(200);
    expect(confirm).toHaveBeenCalledWith(true, "confirm", {});
  });

  it("says it wasn't done once the dialog is cancelled, and leaves the answer as it was with no dialog to ask in", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Confirm it's you to continue", reauthRequired: true }, { status: 403 })));
    const said = async () => {
      const res = await fetchWithReauth("/api/config?secrets=1");
      return [res.status, await res.json()];
    };
    expect(await said()).toEqual([403, { error: "Confirm it's you to continue", reauthRequired: true }]);
    registerReauthPrompt(async () => false);
    expect(await said()).toEqual([403, { error: "You didn't confirm it's you, so nothing was done.", reauthRequired: true }]);
  });

  it("passes on a provider session's way to confirm (#504)", async () => {
    const confirm = vi.fn(async () => true);
    registerReauthPrompt(confirm);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ reauthRequired: true, provider: "Nextcloud", password: false }, { status: 403 }))
        .mockResolvedValueOnce(Response.json({ ok: true }))
    );
    expect((await fetchWithReauth("/api/sign-in", { method: "PUT" })).status).toBe(200);
    expect(confirm).toHaveBeenCalledWith(false, "confirm", { provider: "Nextcloud", password: false });
  });

  it("passes on that the account can confirm with a passkey (#676)", async () => {
    const confirm = vi.fn(async () => true);
    registerReauthPrompt(confirm);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(Response.json({ reauthRequired: true, passkey: true, password: true }, { status: 403 }))
        .mockResolvedValueOnce(Response.json({ ok: true }))
    );
    expect((await fetchWithReauth("/api/password", { method: "POST" })).status).toBe(200);
    expect(confirm).toHaveBeenCalledWith(false, "confirm", { passkey: true });
  });

  it("returns the response untouched when no dialog is mounted", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({ error: "Unauthorized" }, { status: 401 })));
    expect((await fetchWithReauth("/api/settings")).status).toBe(401);
  });
});

describe("two dialogs on a page (#546)", () => {
  it("asks the latest, and the one that goes takes only itself", async () => {
    registerReauthPrompt(null);
    const first = vi.fn(async () => true);
    const second = vi.fn(async () => true);
    registerReauthPrompt(first);
    const dropSecond = registerReauthPrompt(second);
    await requestReauth();
    expect(second).toHaveBeenCalledTimes(1);
    dropSecond();
    await requestReauth();
    expect(first).toHaveBeenCalledTimes(1);
  });
});

// fetchConfirming: a check (Test connection, Connect a service, an API
// widget's Test) confirms it's them where it would send a stored secret
// somewhere new, and says an ended session in its own words.
describe("fetchConfirming", () => {
  afterEach(() => {
    registerReauthPrompt(null);
    vi.unstubAllGlobals();
  });

  it("confirms on a 403 asking for it, and sends the request again", async () => {
    const prompt = vi.fn(async () => true);
    registerReauthPrompt(prompt);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ reauthRequired: true }, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    const init = { method: "POST", body: "{}" };
    expect((await fetchConfirming("/api/monitor/test", init)).status).toBe(200);
    expect(prompt).toHaveBeenCalledWith(false, "confirm", {});
    expect(fetchMock.mock.calls[1]).toEqual(["/api/monitor/test", init]);
  });

  it("hands back a 401 as it came, with no dialog", async () => {
    const prompt = vi.fn(async () => true);
    registerReauthPrompt(prompt);
    const fetchMock = vi.fn().mockResolvedValueOnce(Response.json({ error: "Unauthorized" }, { status: 401 }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await fetchConfirming("/api/monitor/test")).status).toBe(401);
    expect(prompt).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
