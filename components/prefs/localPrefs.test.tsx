import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addPending, putLocalPrefs, readLocalPrefs, readNotKept, settlePending, tellOwnPrefs, tellVisitorPrefs, waitsForSignIn, writeNotKept } from "@/lib/account-prefs-client";
import { NOT_KEPT_KEY, OWN_PREFS_KEY, PENDING_KEY } from "@/lib/account-prefs-keys";
import { OWN_PREFS_COOKIE } from "@/lib/own-prefs-cookie";
import { fingerprint } from "@/lib/fingerprint";

// This browser's side of an account's preferences (#1110, #1102, #1108).
beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  document.cookie = `${OWN_PREFS_COOKIE}=; Path=/; Max-Age=0`;
});

describe("putting another device's changes in this browser's copy", () => {
  it("changes those keys and leaves the rest", () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    localStorage.setItem("ctrlcenter:density", "compact");
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    expect(putLocalPrefs({ "ctrlcenter:theme": "light", "ctrlcenter:density": null })).toBe(true);
    expect(readLocalPrefs()).toEqual({ "ctrlcenter:theme": "light", "ctrlcenter:favorites": '["plex"]' });
  });

  it("puts back what was there when storage has no room for all of it", () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, k: string, v: string) {
      if (v === "too big") throw new DOMException("full", "QuotaExceededError");
      real.call(this, k, v);
    });
    expect(putLocalPrefs({ "ctrlcenter:theme": "light", "ctrlcenter:favorites": "too big" })).toBe(false);
    expect(readLocalPrefs()).toEqual({ "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["plex"]' });
  });
});

describe("a change that wasn't kept, kept to be read on the next page", () => {
  it("comes back as it was, for its own account", () => {
    writeNotKept("sam", { keys: ["ctrlcenter:dashboard", "ctrlcenter:prefs"], choices: { start: null, mine: true, prefs: ["units"] } });
    expect(readNotKept("sam")).toEqual({ keys: ["ctrlcenter:dashboard", "ctrlcenter:prefs"], choices: { start: null, mine: true, prefs: ["units"] } });
    expect(readNotKept("ana")).toBeNull();
    writeNotKept("sam", { keys: ["ctrlcenter:motion"], choices: null });
    expect(readNotKept("sam")).toEqual({ keys: ["ctrlcenter:motion"], choices: null });
    writeNotKept("sam", null);
    expect(localStorage.getItem(NOT_KEPT_KEY)).toBeNull();
  });

  it("is nothing where what's stored isn't one", () => {
    for (const bad of ["{", "null", '{"id":"sam"}', '{"id":"sam","keys":["nope"]}', '{"id":"sam","keys":[]}']) {
      localStorage.setItem(NOT_KEPT_KEY, bad);
      expect(readNotKept("sam")).toBeNull();
    }
  });
});

describe("a change waiting for an account signed out here", () => {
  it("is one whose values were put away with it", () => {
    expect(waitsForSignIn()).toBe(false);
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme"] }));
    expect(waitsForSignIn()).toBe(false);
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme"], values: { "ctrlcenter:theme": "dark" } }));
    expect(waitsForSignIn()).toBe(true);
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: [], values: {} }));
    expect(waitsForSignIn()).toBe(false);
  });
});

describe("a change waiting for its account to sign in again", () => {
  // It said "Change waiting" by Sign in for good, for one that can't go.
  it("isn't one the account refused as too big, unless it has changed since", () => {
    const wait = (values: Record<string, string>) => localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: Object.keys(values), values }));
    localStorage.setItem("ctrlcenter:prefs-too-large", JSON.stringify({ id: "sam", key: "ctrlcenter:themes", hash: fingerprint("[big]"), message: "Too big." }));
    wait({ "ctrlcenter:themes": "[big]" });
    expect(waitsForSignIn()).toBe(false);
    wait({ "ctrlcenter:themes": "[]" });
    expect(waitsForSignIn()).toBe(true);
    wait({ "ctrlcenter:themes": "[big]", "ctrlcenter:theme": "dark" });
    expect(waitsForSignIn()).toBe(true);
  });
});

describe("telling the server this browser keeps its own", () => {
  const cookie = () => document.cookie.split("; ").find((c) => c.startsWith(`${OWN_PREFS_COOKIE}=`));
  it("sets the cookie only while it does, and takes it away after", () => {
    localStorage.setItem("ctrlcenter:prefs", '{"units":"imperial"}');
    tellOwnPrefs("sam", "m1");
    expect(cookie()).toBeUndefined();
    localStorage.setItem(OWN_PREFS_KEY, "sam");
    tellOwnPrefs("sam", "m1");
    expect(JSON.parse(decodeURIComponent(cookie()!.split("=")[1]))).toEqual({ for: "m1", prefs: { units: "imperial" } });
    localStorage.removeItem(OWN_PREFS_KEY);
    tellOwnPrefs("sam", "m1");
    expect(cookie()).toBeUndefined();
  });

  // #1362, and nothing of where the weather is, nor of the pins and the look.
  it("says a change to them that the account hasn't had yet, and nothing once it has", () => {
    tellOwnPrefs("sam", "m1");
    const chosen = '{"units":"metric","location":{"latitude":1,"longitude":2,"source":"manual"}}';
    localStorage.setItem("ctrlcenter:prefs", chosen);
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    addPending("sam", ["ctrlcenter:favorites"], {}, {});
    expect(cookie()).toBeUndefined();
    addPending("sam", ["ctrlcenter:prefs"], {}, { "ctrlcenter:prefs": 100 });
    expect(JSON.parse(decodeURIComponent(cookie()!.split("=")[1]))).toEqual({ for: "m1", prefs: { units: "metric" }, waits: 100 });
    settlePending("sam", { "ctrlcenter:prefs": chosen }, { "ctrlcenter:prefs": 200 });
    expect(cookie()).toBeUndefined();
  });

  // #1473: signed out, the page was drawn with the site's, then changed.
  it("says what a visitor chose, with nobody's name on it, and nothing once they've chosen nothing", () => {
    tellVisitorPrefs();
    expect(cookie()).toBeUndefined();
    localStorage.setItem("ctrlcenter:prefs", '{"weekStart":"monday","greetingName":"Sam","location":{"latitude":1,"longitude":2,"source":"manual"}}');
    tellVisitorPrefs();
    expect(JSON.parse(decodeURIComponent(cookie()!.split("=")[1]))).toEqual({ for: "", prefs: { weekStart: "monday" } });
    // Signing in to an account this browser follows takes it away.
    tellOwnPrefs("sam", "m1");
    expect(cookie()).toBeUndefined();
    tellVisitorPrefs();
    localStorage.setItem("ctrlcenter:prefs", '{"greetingName":"Sam"}');
    tellVisitorPrefs();
    expect(cookie()).toBeUndefined();
  });
});
