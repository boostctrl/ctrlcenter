import { describe, expect, it } from "vitest";
import { fingerprint } from "./fingerprint";
import { OWN_PREFS_COOKIE, VISITORS, ownPrefsCookie, readOwnPrefsCookie, readWaitingPrefsCookie } from "./own-prefs-cookie";

// What a browser keeping its own look and settings tells the server for the
// first paint (#1108).
const valueOf = (set: string) => decodeURIComponent(set.split(";")[0].slice(OWN_PREFS_COOKIE.length + 1));

describe("the cookie of a browser that keeps its own", () => {
  it("holds the zone, clock, weeks, where apps and stories open and units, and nothing of where the weather is", () => {
    const set = ownPrefsCookie("m1", { timezone: "Asia/Tokyo", timeFormat: "24h", weekStart: "monday", openApps: "same-tab", openStories: "site", units: "metric", location: { label: "Osaka", latitude: 34.7, longitude: 135.5, source: "manual" } }, true);
    // Nor the account by name: every service at the address is sent it.
    expect(JSON.parse(valueOf(set))).toEqual({ for: "m1", prefs: { timezone: "Asia/Tokyo", timeFormat: "24h", weekStart: "monday", openApps: "same-tab", openStories: "site", units: "metric" } });
    expect(set).toMatch(/; Path=\/; Max-Age=\d+; SameSite=Lax; Secure$/);
    expect(ownPrefsCookie("m1", {}, false)).not.toContain("Secure");
    expect(readOwnPrefsCookie(valueOf(set), "m1")).toEqual({ timezone: "Asia/Tokyo", timeFormat: "24h", weekStart: "monday", openApps: "same-tab", openStories: "site", units: "metric" });
  });

  it("is taken away once the browser follows the account", () => {
    expect(ownPrefsCookie("m1", null, false)).toBe(`${OWN_PREFS_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`);
  });

  it("is a visitor's or an account's, never read as the other's (#1473)", () => {
    const visitors = valueOf(ownPrefsCookie(VISITORS, { timeFormat: "24h" }, false));
    expect(readOwnPrefsCookie(visitors, VISITORS)).toEqual({ timeFormat: "24h" });
    expect(readOwnPrefsCookie(visitors, "m1")).toBeNull();
    expect(readOwnPrefsCookie(valueOf(ownPrefsCookie("m1", { timeFormat: "24h" }, false)), VISITORS)).toBeNull();
    expect(readOwnPrefsCookie(JSON.stringify({ prefs: { timeFormat: "24h" } }), VISITORS)).toBeNull();
  });

  it("is only read for the account it's for, and only for what it may hold", () => {
    const raw = JSON.stringify({ for: "m1", prefs: { units: "metric", timezone: "Nowhere/Real<script>", greetingName: "x" } });
    expect(readOwnPrefsCookie(raw, "m2")).toBeNull();
    expect(readOwnPrefsCookie(raw, "m1")).toEqual({ units: "metric" });
    // Nor one from before the mark, that named its account by a hash of it
    // anyone could make (#1394).
    expect(readOwnPrefsCookie(JSON.stringify({ for: fingerprint("sam"), prefs: { units: "metric" } }), "m1")).toBeNull();
    for (const bad of [undefined, "", "{", "null", "[]", '"sam"']) expect(readOwnPrefsCookie(bad, "m1")).toBeNull();
    expect(readOwnPrefsCookie(JSON.stringify({ for: "m1" }), "m1")).toEqual({});
  });

  // #1362: a clock set offline was drawn as the account had it on the next
  // page, then changed.
  it("says a change still on its way to the account, until the account has it or a later one", () => {
    const waiting = valueOf(ownPrefsCookie("m1", { units: "metric" }, false, 100));
    expect(ownPrefsCookie("m1", { units: "metric" }, false, 100)).toContain("; Max-Age=2592000;");
    expect(ownPrefsCookie("m1", { units: "metric" }, false)).toContain("; Max-Age=31536000;");
    expect(readWaitingPrefsCookie(waiting, "m1", 100)).toEqual({ units: "metric" });
    expect(readWaitingPrefsCookie(waiting, "m1", 0)).toEqual({ units: "metric" });
    expect(readWaitingPrefsCookie(waiting, "m1", 101)).toBeNull();
    expect(readWaitingPrefsCookie(waiting, "m2", 100)).toBeNull();
    // The browser still follows its account, and one that doesn't has
    // nothing on its way.
    expect(readOwnPrefsCookie(waiting, "m1")).toBeNull();
    expect(readWaitingPrefsCookie(valueOf(ownPrefsCookie("m1", { units: "metric" }, false)), "m1", 0)).toBeNull();
    // Nor has a visitor.
    expect(readWaitingPrefsCookie(valueOf(ownPrefsCookie(VISITORS, { units: "metric" }, false, 100)), VISITORS, 0)).toBeNull();
  });
});
