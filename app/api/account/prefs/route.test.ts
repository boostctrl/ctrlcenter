import { describe, it, expect, beforeAll, vi } from "vitest";
import { useScratchConfig, request, adminSession, memberSession } from "@/lib/testing/routes";

// The signed-in account's own preferences (#637).
let route: typeof import("./route");
let admin: string;
let sam: string;

beforeAll(async () => {
  await useScratchConfig();
  vi.stubEnv("ADMIN_PASSWORD", "pw");
  route = await import("./route");
  admin = await adminSession();
  sam = await memberSession("sam");
});

const call = (method: "GET" | "PUT" | "PATCH", session?: string, body?: unknown) =>
  route[method](request("/api/account/prefs", { method, session, body }));

describe("/api/account/prefs", () => {
  it("is for the signed-in only", async () => {
    expect((await call("GET")).status).toBe(401);
    expect((await call("PATCH", undefined, { values: { "ctrlcenter:theme": "dark" } })).status).toBe(401);
  });

  it("keeps each account's own, replaced whole or changed a key at a time", async () => {
    expect(await (await call("GET", sam)).json()).toEqual({ values: null, changed: {} });
    expect((await call("PUT", sam, { values: { "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["plex"]' } })).status).toBe(200);
    expect((await call("PATCH", sam, { values: { "ctrlcenter:theme": "light", "ctrlcenter:favorites": null } })).status).toBe(200);
    expect((await (await call("GET", sam)).json()).values).toEqual({ "ctrlcenter:theme": "light" });
    // The admin's are the admin's.
    expect(await (await call("GET", admin)).json()).toEqual({ values: null, changed: {} });
  });

  it("takes only its own keys, as strings", async () => {
    expect((await call("PATCH", sam, { values: { "ctrlcenter:signin-name": "sam" } })).status).toBe(400);
    expect((await call("PATCH", sam, { values: { "ctrlcenter:theme": 3 } })).status).toBe(400);
    expect((await call("PUT", sam, { values: { "ctrlcenter:theme": null } })).status).toBe(400);
    expect((await call("PATCH", sam, "nope")).status).toBe(400);
  });

  // #1024: a change sent with what it was changed from isn't made over a
  // newer one from another device.
  it("leaves a key the account has changed since, and says so", async () => {
    await call("PUT", sam, { values: { "ctrlcenter:theme": "light", "ctrlcenter:font": "inter" } });
    // Another device set the theme to dawn.
    await call("PATCH", sam, { values: { "ctrlcenter:theme": "dawn" } });
    const res = await call("PATCH", sam, {
      values: { "ctrlcenter:theme": "dark", "ctrlcenter:font": "mono" },
      base: { "ctrlcenter:theme": "light", "ctrlcenter:font": "inter" },
    });
    expect((await res.json()).conflicts).toEqual({ "ctrlcenter:theme": "dawn" });
    expect((await (await call("GET", sam)).json()).values).toEqual({ "ctrlcenter:theme": "dawn", "ctrlcenter:font": "mono" });
    // Already as sent is no conflict; with no base, it's made as before.
    expect((await (await call("PATCH", sam, { values: { "ctrlcenter:font": "mono" }, base: { "ctrlcenter:font": "inter" } })).json()).conflicts).toEqual({});
    await call("PATCH", sam, { values: { "ctrlcenter:theme": "dark" } });
    expect((await (await call("GET", sam)).json()).values["ctrlcenter:theme"]).toBe("dark");
    // As the tests after it found it.
    await call("PUT", sam, { values: { "ctrlcenter:theme": "light" } });
  });

  // #1055: Motion set back on the phone (Reduced, As themed, Reduced) was
  // overwritten by the laptop's older change.
  it("says when each key last changed, to the account alone, and refuses a waiting change older than the key's time", async () => {
    await call("PUT", sam, { values: { "ctrlcenter:motion": "reduced", "ctrlcenter:theme": "light" } });
    const read = await (await call("GET", sam)).json();
    const seen: number = read.changed["ctrlcenter:motion"];
    expect(seen).toBeGreaterThan(0);
    // The theme was light already: it keeps the time it had.
    expect(read.changed["ctrlcenter:theme"]).toBeLessThan(seen);
    // Nobody else's: the admin's account has its own, none yet.
    expect(await (await call("GET", admin)).json()).toEqual({ values: null, changed: {} });
    // The phone: As themed, then Reduced again. Each answer has the times.
    const themed = await (await call("PATCH", sam, { values: { "ctrlcenter:motion": "themed" } })).json();
    expect(themed.changed["ctrlcenter:motion"]).toBeGreaterThan(seen);
    await call("PATCH", sam, { values: { "ctrlcenter:motion": "reduced" } });
    // The laptop's change, made from Reduced before all that.
    const late = await (
      await call("PATCH", sam, { values: { "ctrlcenter:motion": "full" }, base: { "ctrlcenter:motion": "reduced" }, at: { "ctrlcenter:motion": seen } })
    ).json();
    expect(late.conflicts).toEqual({ "ctrlcenter:motion": "reduced" });
    expect((await (await call("GET", sam)).json()).values["ctrlcenter:motion"]).toBe("reduced");
    // A page of 3.7.0 left open sends no time, and is judged as it was.
    const old = await (await call("PATCH", sam, { values: { "ctrlcenter:motion": "full" }, base: { "ctrlcenter:motion": "reduced" } })).json();
    expect(old.conflicts).toEqual({});
    // A whole replace says the times too.
    expect((await (await call("PUT", sam, { values: { "ctrlcenter:theme": "light" } })).json()).changed["ctrlcenter:theme"]).toBeGreaterThan(0);
  });

  // #1056: favorites pinned on two devices weren't merged.
  it("merges a waiting change to favorites with a newer one, and says what the account holds now", async () => {
    await call("PUT", sam, { values: { "ctrlcenter:favorites": '["plex"]', "ctrlcenter:theme": "light" } });
    const seen: number = (await (await call("GET", sam)).json()).changed["ctrlcenter:favorites"];
    await call("PATCH", sam, { values: { "ctrlcenter:favorites": '["plex","mealie"]' } });
    const res = await (
      await call("PATCH", sam, {
        values: { "ctrlcenter:favorites": '["plex","jellyfin"]' },
        base: { "ctrlcenter:favorites": '["plex"]' },
        at: { "ctrlcenter:favorites": seen },
      })
    ).json();
    expect(res).toMatchObject({ ok: true, conflicts: {}, merged: { "ctrlcenter:favorites": '["plex","mealie","jellyfin"]' } });
    expect((await (await call("GET", sam)).json()).values["ctrlcenter:favorites"]).toBe('["plex","mealie","jellyfin"]');
    // As the tests after it found it.
    await call("PUT", sam, { values: { "ctrlcenter:theme": "light" } });
  });

  // The try-out of #1056: a start board chosen offline lost to the phone's,
  // and the page said only "Saved to your account".
  it("says when a start board or My board chosen with a waiting change wasn't kept", async () => {
    const DASH = "ctrlcenter:dashboard";
    const board = (d: Record<string, unknown>) => JSON.stringify({ hiddenApps: [], hiddenGroups: [], ...d });
    await call("PUT", sam, { values: { [DASH]: board({ start: "home" }), "ctrlcenter:theme": "light" } });
    const seen: number = (await (await call("GET", sam)).json()).changed[DASH];
    await call("PATCH", sam, { values: { [DASH]: board({ start: "kitchen" }) } });
    const lost = await (
      await call("PATCH", sam, { values: { [DASH]: board({ start: "media", hiddenApps: ["nas"] }) }, base: { [DASH]: board({ start: "home" }) }, at: { [DASH]: seen } })
    ).json();
    // What was hidden here is merged in; the start board is the phone's.
    expect(lost).toMatchObject({ ok: true, conflicts: {}, replaced: [DASH] });
    expect(JSON.parse(lost.merged[DASH])).toEqual({ hiddenApps: ["nas"], hiddenGroups: [], start: "kitchen" });
    // Hiding alone loses nothing.
    const now: number = (await (await call("GET", sam)).json()).changed[DASH];
    await call("PATCH", sam, { values: { [DASH]: board({ start: "kitchen", hiddenApps: ["nas", "wiki"] }) } });
    const kept = await (
      await call("PATCH", sam, {
        values: { [DASH]: board({ start: "kitchen", hiddenApps: ["nas", "plex"] }) },
        base: { [DASH]: lost.merged[DASH] },
        at: { [DASH]: now },
      })
    ).json();
    expect(kept).toMatchObject({ ok: true, replaced: [] });
    // As the tests after it found it.
    await call("PUT", sam, { values: { "ctrlcenter:theme": "light" } });
  });

  it("takes only whole times, for its own keys", async () => {
    expect((await call("PATCH", sam, { values: { "ctrlcenter:theme": "dark" }, at: { "ctrlcenter:theme": -1 } })).status).toBe(400);
    expect((await call("PATCH", sam, { values: { "ctrlcenter:theme": "dark" }, at: { "ctrlcenter:theme": "5" } })).status).toBe(400);
    expect((await call("PATCH", sam, { values: { "ctrlcenter:theme": "dark" }, at: { "ctrlcenter:signin-name": 5 } })).status).toBe(400);
    expect((await call("PATCH", sam, { values: { "ctrlcenter:theme": "light" }, at: { "ctrlcenter:theme": 5 } })).status).toBe(200);
  });

  // #1023: one value past the limit was refused as "Not a set of
  // preferences", which the page took for a failure to try again.
  it("says so when one value alone is more than an account keeps", async () => {
    const res = await call("PUT", sam, { values: { "ctrlcenter:themes": "x".repeat(400_000) } });
    expect(res.status).toBe(413);
    expect((await res.json()).error).toMatch(/come to 391 KB, more than the 256 KB an account keeps/);
  });

  it("says so when it's more than an account keeps", async () => {
    const res = await call("PATCH", sam, { values: { "ctrlcenter:themes": "x".repeat(200_000), "ctrlcenter:wallpaper": "y".repeat(100_000) } });
    expect(res.status).toBe(413);
    expect((await res.json()).error).toMatch(/come to 294 KB, more than the 256 KB an account keeps/);
    expect((await (await call("GET", sam)).json()).values).toEqual({ "ctrlcenter:theme": "light" });
  });
});
