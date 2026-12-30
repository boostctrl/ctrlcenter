import { describe, it, expect, beforeEach } from "vitest";
import { accountPrefsScript, ACCOUNT_MARK_KEY, OWN_PREFS_KEY, PENDING_KEY, VISITOR_KEY, type AccountPrefs, type PrefTimes } from "@/lib/account-prefs-keys";
import { serializeForScript } from "@/lib/serialize";

// The inline script that brings an account's preferences into the browser
// before the first paint (#637), run as the page runs it.
function load(id: string | null, values: AccountPrefs | null = null, extra: { unavailable?: boolean; changed?: PrefTimes } = {}) {
  delete window.__ccAccountPrefs;
  new Function(accountPrefsScript(serializeForScript({ id, values, ...extra })))();
  return window.__ccAccountPrefs;
}
const store = () =>
  Object.fromEntries(
    Object.keys(localStorage)
      .sort()
      .map((k) => [k, localStorage.getItem(k)])
  );

beforeEach(() => localStorage.clear());

describe("bringing an account's preferences in (#637)", () => {
  it("leaves a visitor's browser alone", () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    expect(load(null)).toBeUndefined();
    expect(store()).toEqual({ "ctrlcenter:theme": "dark" });
  });

  it("takes the account's on a browser with nothing of its own, and puts the visitor's back on sign-out", () => {
    localStorage.setItem("ctrlcenter:signin-name", "sam");
    expect(load("sam", { "ctrlcenter:theme": "light" })).toMatchObject({ state: "ok" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBe("sam");

    load(null);
    expect(store()).toEqual({ "ctrlcenter:signin-name": "sam" });
  });

  it("makes this browser's the account's when the account has none kept", () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    expect(load("sam", null)).toMatchObject({ state: "upload" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBe("sam");
    // An account reset to nothing asks nothing of a new browser either…
    localStorage.clear();
    localStorage.setItem("ctrlcenter:theme", "dark");
    expect(load("sam", {})).toMatchObject({ state: "upload" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    // …while a browser that follows the account takes the reset.
    expect(load("sam", {})).toMatchObject({ state: "ok" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBeNull();
  });

  it("puts the account's first without asking when both have choices (#1020), and the browser's back on sign-out", () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    localStorage.setItem("ctrlcenter:favorites", '["nas"]');
    expect(load("sam", { "ctrlcenter:theme": "light" })).toMatchObject({ state: "ok", values: { "ctrlcenter:theme": "light" } });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    expect(localStorage.getItem("ctrlcenter:favorites")).toBeNull();
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBe("sam");
    // Signed out, this browser's own come back.
    load(null);
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    expect(localStorage.getItem("ctrlcenter:favorites")).toBe('["nas"]');
  });

  it("leaves a browser that keeps its own look and settings for this account as they are, but for the dashboard (#1020)", () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    localStorage.setItem("ctrlcenter:favorites", '["nas"]');
    localStorage.setItem(OWN_PREFS_KEY, "sam");
    const account = { "ctrlcenter:theme": "light", "ctrlcenter:favorites": '["plex"]', "ctrlcenter:dashboard": '{"start":"media"}' };
    expect(load("sam", account)).toMatchObject({ state: "own" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    // The dashboard, favorites included, follows the account: the server
    // draws `/` and My board from the account's copy.
    expect(localStorage.getItem("ctrlcenter:favorites")).toBe('["plex"]');
    expect(localStorage.getItem("ctrlcenter:dashboard")).toBe('{"start":"media"}');
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBe("sam");

    // A change made here stays; one the account has from elsewhere comes.
    localStorage.setItem("ctrlcenter:theme", "dawn");
    expect(load("sam", { ...account, "ctrlcenter:favorites": '["plex","nas"]' })).toMatchObject({ state: "own" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dawn");
    expect(localStorage.getItem("ctrlcenter:favorites")).toBe('["plex","nas"]');
    // A dashboard change not yet sent isn't undone.
    localStorage.setItem("ctrlcenter:dashboard", '{"start":"kitchen"}');
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:dashboard"] }));
    load("sam", account);
    expect(localStorage.getItem("ctrlcenter:dashboard")).toBe('{"start":"kitchen"}');

    // Signed out: the look stays, changes and all, as this browser's own;
    // its own favorites come back, and nothing of the account's is left.
    load(null);
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dawn");
    expect(localStorage.getItem("ctrlcenter:favorites")).toBe('["nas"]');
    expect(localStorage.getItem("ctrlcenter:dashboard")).toBeNull();
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBeNull();
    // It stays this browser's choice for the account.
    expect(load("sam", account)).toMatchObject({ state: "own" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dawn");
    load(null);

    // Another account signed in here follows its own account, as usual.
    expect(load("kim", { "ctrlcenter:theme": "light" })).toMatchObject({ state: "ok" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    // Then this one, without signing out between: its browser's own look
    // comes back, not Kim's.
    expect(load("sam", account)).toMatchObject({ state: "own" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dawn");
    load(null);
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dawn");
    expect(localStorage.getItem("ctrlcenter:favorites")).toBe('["nas"]');
  });

  it("keeps a browser's own look, changes and all, through another account signing in over it (#1020)", () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    localStorage.setItem("ctrlcenter:favorites", '["nas"]');
    localStorage.setItem(OWN_PREFS_KEY, "sam");
    load("sam", { "ctrlcenter:theme": "light", "ctrlcenter:favorites": '["plex"]' });
    localStorage.setItem("ctrlcenter:theme", "dawn");
    // Kim signs in without Sam signing out first.
    expect(load("kim", { "ctrlcenter:theme": "light", "ctrlcenter:favorites": '["kims"]' })).toMatchObject({ state: "ok" });
    expect(localStorage.getItem("ctrlcenter:favorites")).toBe('["kims"]');
    load(null);
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dawn");
    expect(localStorage.getItem("ctrlcenter:favorites")).toBe('["nas"]');
  });

  it("follows the account's copy on every later load, changes from other devices included", () => {
    load("sam", { "ctrlcenter:theme": "light" });
    localStorage.setItem("ctrlcenter:font", "stale");
    load("sam", { "ctrlcenter:theme": "dark", "ctrlcenter:favorites": "[]" });
    expect(store()).toMatchObject({ "ctrlcenter:theme": "dark", "ctrlcenter:favorites": "[]" });
    expect(localStorage.getItem("ctrlcenter:font")).toBeNull();
  });

  it("never shows one account's choices to the next one signed in here", () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    load("sam", { "ctrlcenter:theme": "dark" });
    load("sam", { "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["sams-app"]' });
    // Kim signs in next, with nothing kept: the visitor's choices start Kim off.
    expect(load("kim", null)).toMatchObject({ state: "upload" });
    expect(localStorage.getItem("ctrlcenter:favorites")).toBeNull();
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    expect(JSON.parse(localStorage.getItem(VISITOR_KEY)!)).toEqual({ "ctrlcenter:theme": "dark" });
  });

  it("carries a stored string that tries to end the script as plain text", () => {
    const sly = '</script><script>window.pwned=1</script>';
    load("sam", { "ctrlcenter:theme": sly });
    expect(accountPrefsScript(serializeForScript({ id: "sam", values: { "ctrlcenter:theme": sly } }))).not.toContain("</script>");
    expect(localStorage.getItem("ctrlcenter:theme")).toBe(sly);
  });

  it("keeps what this browser changed and the account hasn't confirmed (#654)", () => {
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem("ctrlcenter:font", '{"dark":"mono"}');
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme"] }));
    // The page was drawn from the account's older copy.
    expect(load("sam", { "ctrlcenter:theme": "dark", "ctrlcenter:font": '{"dark":"inter"}' })).toMatchObject({ state: "ok" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    expect(localStorage.getItem("ctrlcenter:font")).toBe('{"dark":"inter"}');
    // Another account's pending changes aren't this one's.
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "lee", keys: ["ctrlcenter:font"] }));
    load("sam", { "ctrlcenter:theme": "dark" });
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
  });

  // #1022: a session ended from elsewhere took the change it hadn't sent.
  it("keeps a change the account never got through a sign-out, for when it signs in again", () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    load("sam", { "ctrlcenter:theme": "dark", "ctrlcenter:font": "inter" });
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme"], base: { "ctrlcenter:theme": "dark" } }));
    load(null);
    // Signed out, the browser's own come back.
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)!)).toMatchObject({ id: "sam", values: { "ctrlcenter:theme": "light" } });
    // Signing in again, it's put back, to be sent.
    expect(load("sam", { "ctrlcenter:theme": "dark", "ctrlcenter:font": "inter" })).toMatchObject({ state: "ok", replaced: false });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    expect(localStorage.getItem("ctrlcenter:font")).toBe("inter");
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)!)).toEqual({ id: "sam", keys: ["ctrlcenter:theme"], base: { "ctrlcenter:theme": "dark" }, at: {} });

    // Unless the account had a newer one meanwhile, which it keeps, and says.
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme"], base: { "ctrlcenter:theme": "dark" } }));
    load(null);
    expect(load("sam", { "ctrlcenter:theme": "dawn" })).toMatchObject({ state: "ok", replaced: true });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dawn");
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();

    // Another account signing in here doesn't get it.
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme"], base: { "ctrlcenter:theme": "dawn" } }));
    load(null);
    load("kim", { "ctrlcenter:theme": "kims" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("kims");
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it("lets the account's newer value win over a change here it never got (#1024)", () => {
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem("ctrlcenter:font", '{"dark":"mono"}');
    // Both changed here from the account's "dark" and "inter", unsent.
    localStorage.setItem(
      PENDING_KEY,
      JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme", "ctrlcenter:font"], base: { "ctrlcenter:theme": "dark", "ctrlcenter:font": '{"dark":"inter"}' } })
    );
    // Since then, another device set the theme to "dawn"; the font is as it was.
    load("sam", { "ctrlcenter:theme": "dawn", "ctrlcenter:font": '{"dark":"inter"}' });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dawn");
    expect(localStorage.getItem("ctrlcenter:font")).toBe('{"dark":"mono"}');
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)!)).toEqual({ id: "sam", keys: ["ctrlcenter:font"], base: { "ctrlcenter:font": '{"dark":"inter"}' }, at: {} });
    // Removed elsewhere counts as changed.
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:font"], base: { "ctrlcenter:font": '{"dark":"inter"}' } }));
    load("sam", { "ctrlcenter:theme": "dawn" });
    expect(localStorage.getItem("ctrlcenter:font")).toBeNull();
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it("counts a change the account already holds as settled, not replaced", () => {
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem("ctrlcenter:font", '{"dark":"mono"}');
    // Sent as the page went, so its answer never came: the account has it.
    localStorage.setItem(
      PENDING_KEY,
      JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme", "ctrlcenter:font"], base: { "ctrlcenter:theme": "dark", "ctrlcenter:font": '{"dark":"inter"}' } })
    );
    expect(load("sam", { "ctrlcenter:theme": "light", "ctrlcenter:font": '{"dark":"inter"}' })).toMatchObject({ state: "ok", replaced: false });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)!)).toEqual({ id: "sam", keys: ["ctrlcenter:font"], base: { "ctrlcenter:font": '{"dark":"inter"}' }, at: {} });
    // All of it there: nothing is left to send.
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme"], base: { "ctrlcenter:theme": "dark" } }));
    expect(load("sam", { "ctrlcenter:theme": "light" })).toMatchObject({ replaced: false });
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    // A change kept through a sign-out is compared as it was kept.
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme"], base: { "ctrlcenter:theme": "dark" }, values: { "ctrlcenter:theme": "dawn" } }));
    localStorage.setItem("ctrlcenter:theme", "visitor");
    localStorage.removeItem(ACCOUNT_MARK_KEY);
    expect(load("sam", { "ctrlcenter:theme": "dawn" })).toMatchObject({ replaced: false });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dawn");
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });

  // #1055: Motion set back on the phone (Reduced, As themed, Reduced) was
  // overwritten by a change a closed tab on the laptop had left waiting.
  it("lets the account's newer value win when the key has changed since, even back to what it was", () => {
    const MOTION = "ctrlcenter:motion";
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem(MOTION, "full");
    localStorage.setItem("ctrlcenter:font", "mono");
    const waiting = { id: "sam", keys: [MOTION, "ctrlcenter:font"], base: { [MOTION]: "reduced", "ctrlcenter:font": "inter" }, at: { [MOTION]: 100, "ctrlcenter:font": 100 } };
    localStorage.setItem(PENDING_KEY, JSON.stringify(waiting));
    // Motion holds what it was changed from, but changed twice since; the font didn't.
    const account = { [MOTION]: "reduced", "ctrlcenter:font": "inter" };
    expect(load("sam", account, { changed: { [MOTION]: 300, "ctrlcenter:font": 100 } })).toMatchObject({
      state: "ok",
      replaced: true,
      // Which, for the page to name it.
      replacedKeys: [MOTION],
      changed: { [MOTION]: 300, "ctrlcenter:font": 100 },
    });
    expect(localStorage.getItem(MOTION)).toBe("reduced");
    expect(localStorage.getItem("ctrlcenter:font")).toBe("mono");
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)!)).toEqual({ id: "sam", keys: ["ctrlcenter:font"], base: { "ctrlcenter:font": "inter" }, at: { "ctrlcenter:font": 100 } });

    // Judged by its base alone, it would have been sent: as it still is
    // where there's no time to go by, a record an older version's page left…
    localStorage.setItem(MOTION, "full");
    localStorage.setItem(PENDING_KEY, JSON.stringify({ ...waiting, keys: [MOTION], at: {} }));
    expect(load("sam", account, { changed: { [MOTION]: 300 } })).toMatchObject({ replaced: false });
    expect(localStorage.getItem(MOTION)).toBe("full");
    // …or a key the account's file has no time for, one an older version wrote.
    localStorage.setItem(PENDING_KEY, JSON.stringify({ ...waiting, keys: [MOTION] }));
    expect(load("sam", account, { changed: {} })).toMatchObject({ replaced: false });
    expect(localStorage.getItem(MOTION)).toBe("full");
    // There, something else held is newer, as before.
    expect(load("sam", { [MOTION]: "themed" }, { changed: {} })).toMatchObject({ replaced: true });
    expect(localStorage.getItem(MOTION)).toBe("themed");
  });

  it("keeps a change's time with it through a sign-out (#1055)", () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    load("sam", { "ctrlcenter:theme": "dark" }, { changed: { "ctrlcenter:theme": 100 } });
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme"], base: { "ctrlcenter:theme": "dark" }, at: { "ctrlcenter:theme": 100 } }));
    load(null);
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)!)).toMatchObject({ at: { "ctrlcenter:theme": 100 }, values: { "ctrlcenter:theme": "light" } });
    // Signing in again after the account set it to light and back: newer.
    expect(load("sam", { "ctrlcenter:theme": "dark" }, { changed: { "ctrlcenter:theme": 200 } })).toMatchObject({ replaced: true });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });

  // #1056: Jellyfin pinned on the laptop, in a tab closed before it went,
  // disappeared when the phone had pinned Mealie meanwhile.
  // The review of #1110: Light and back to Dark here, Dawn on the phone. It
  // said a change to Mode wasn't kept, where nothing had been changed.
  it("doesn't say a change was left out when it had been put back to what it was", () => {
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    for (const [here, replaced] of [["dark", false], ["light", true]] as const) {
      localStorage.setItem("ctrlcenter:theme", here);
      localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme"], base: { "ctrlcenter:theme": "dark" }, at: { "ctrlcenter:theme": 100 } }));
      expect(load("sam", { "ctrlcenter:theme": "dawn" }, { changed: { "ctrlcenter:theme": 200 } })).toMatchObject({ replaced });
      expect(localStorage.getItem("ctrlcenter:theme")).toBe("dawn");
      expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    }
  });

  describe("merging a waiting change to your dashboard (#1056)", () => {
    const FAV = "ctrlcenter:favorites";
    const DASH = "ctrlcenter:dashboard";
    const list = (...ids: string[]) => JSON.stringify(ids);
    const board = (d: Record<string, unknown>) => JSON.stringify({ hiddenApps: [], hiddenGroups: [], ...d });
    const waiting = (keys: string[], base: Record<string, string>, at: Record<string, number>, values?: Record<string, string>) =>
      localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys, base, at, ...(values ? { values } : {}) }));
    beforeEach(() => localStorage.setItem(ACCOUNT_MARK_KEY, "sam"));

    it("shows the merge, and leaves it to send, from what the account holds now", () => {
      localStorage.setItem(FAV, list("plex", "jellyfin"));
      waiting([FAV], { [FAV]: list("plex") }, { [FAV]: 100 });
      const account = { [FAV]: list("plex", "mealie"), "ctrlcenter:theme": "dark" };
      expect(load("sam", account, { changed: { [FAV]: 200, "ctrlcenter:theme": 50 } })).toMatchObject({ state: "ok", replaced: false });
      expect(localStorage.getItem(FAV)).toBe(list("plex", "mealie", "jellyfin"));
      expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
      expect(JSON.parse(localStorage.getItem(PENDING_KEY)!)).toEqual({ id: "sam", keys: [FAV], base: { [FAV]: list("plex", "mealie") }, at: { [FAV]: 200 } });
    });

    it("settles one the account has all of, and merges only where the times say it's older", () => {
      localStorage.setItem(FAV, list("plex", "jellyfin"));
      waiting([FAV], { [FAV]: list("plex") }, { [FAV]: 100 });
      expect(load("sam", { [FAV]: list("jellyfin", "plex") }, { changed: { [FAV]: 200 } })).toMatchObject({ replaced: false });
      expect(localStorage.getItem(FAV)).toBe(list("jellyfin", "plex"));
      expect(localStorage.getItem(PENDING_KEY)).toBeNull();
      // Not changed since: sent as it is.
      localStorage.setItem(FAV, list("nas"));
      waiting([FAV], { [FAV]: list("plex") }, { [FAV]: 200 });
      load("sam", { [FAV]: list("plex") }, { changed: { [FAV]: 200 } });
      expect(localStorage.getItem(FAV)).toBe(list("nas"));
      // No time to go by: the newer one stays, as before.
      waiting([FAV], { [FAV]: list("plex") }, {});
      expect(load("sam", { [FAV]: list("mealie") }, { changed: { [FAV]: 300 } })).toMatchObject({ replaced: true });
      expect(localStorage.getItem(FAV)).toBe(list("mealie"));
    });

    it("merges favorites and the dashboard, keeping the pin of an app it comes to hide (#1481)", () => {
      localStorage.setItem(FAV, list("plex", "nas"));
      localStorage.setItem(DASH, board({ hiddenApps: ["mealie"], start: "media" }));
      waiting([FAV, DASH], { [FAV]: list("plex"), [DASH]: board({ start: "home" }) }, { [FAV]: 100, [DASH]: 100 });
      const account = { [FAV]: list("plex", "mealie"), [DASH]: board({ hiddenGroups: ["media"], start: "kitchen" }) };
      load("sam", account, { changed: { [FAV]: 200, [DASH]: 200 } });
      expect(JSON.parse(localStorage.getItem(DASH)!)).toEqual({ hiddenApps: ["mealie"], hiddenGroups: ["media"], start: "kitchen" });
      expect(localStorage.getItem(FAV)).toBe(list("plex", "mealie", "nas"));
      expect(JSON.parse(localStorage.getItem(PENDING_KEY)!)).toMatchObject({ keys: [FAV, DASH], at: { [FAV]: 200, [DASH]: 200 } });
    });

    it("settles one the account merged while a page stayed open, and takes an unpin made there since", () => {
      // The open page sent [plex, jellyfin]; the account merged in Mealie.
      localStorage.setItem(FAV, list("plex", "jellyfin"));
      waiting([FAV], { [FAV]: list("plex", "jellyfin") }, { [FAV]: 100 });
      const account = { [FAV]: list("plex", "mealie", "jellyfin") };
      expect(load("sam", account, { changed: { [FAV]: 300 } })).toMatchObject({ replaced: false });
      expect(localStorage.getItem(FAV)).toBe(list("plex", "mealie", "jellyfin"));
      expect(localStorage.getItem(PENDING_KEY)).toBeNull();
      // Jellyfin unpinned on that page before it went: taken out of the merge.
      localStorage.setItem(FAV, list("plex"));
      waiting([FAV], { [FAV]: list("plex", "jellyfin") }, { [FAV]: 100 });
      load("sam", account, { changed: { [FAV]: 300 } });
      expect(localStorage.getItem(FAV)).toBe(list("plex", "mealie"));
    });

    // The try-out of #1056: a start board chosen offline lost to the
    // phone's, and the page said only "Saved to your account".
    it("says a start board or My board chosen here wasn't kept, where the account's stayed", () => {
      localStorage.setItem(DASH, board({ hiddenApps: ["nas"], start: "media" }));
      waiting([DASH], { [DASH]: board({ start: "home" }) }, { [DASH]: 100 });
      expect(load("sam", { [DASH]: board({ start: "kitchen" }) }, { changed: { [DASH]: 200 } })).toMatchObject({
        replaced: true,
        replacedKeys: [DASH],
        // Which, and the one kept, for the page to name it.
        replacedChoices: { start: "kitchen" },
      });
      expect(JSON.parse(localStorage.getItem(DASH)!)).toEqual({ hiddenApps: ["nas"], hiddenGroups: [], start: "kitchen" });
      // Only My board, and the account's kept: settled, and still said.
      localStorage.setItem(DASH, board({ mine: ["clock"] }));
      waiting([DASH], { [DASH]: board({}) }, { [DASH]: 100 });
      expect(load("sam", { [DASH]: board({ mine: ["weather"] }) }, { changed: { [DASH]: 200 } })).toMatchObject({ replaced: true, replacedChoices: { mine: true } });
      expect(localStorage.getItem(PENDING_KEY)).toBeNull();
      // Hiding alone, merged, loses nothing.
      localStorage.setItem(DASH, board({ hiddenApps: ["nas"], start: "kitchen" }));
      waiting([DASH], { [DASH]: board({ start: "kitchen" }) }, { [DASH]: 100 });
      expect(load("sam", { [DASH]: board({ hiddenApps: ["wiki"], start: "kitchen" }) }, { changed: { [DASH]: 200 } })).toMatchObject({ replaced: false });
    });

    it("says so once for one an open page was told the account didn't keep as it merged it", () => {
      // The open page sent Media as the start board; the account kept Kitchen.
      localStorage.setItem(DASH, board({ start: "media" }));
      localStorage.setItem(
        PENDING_KEY,
        JSON.stringify({ id: "sam", keys: [DASH], base: { [DASH]: board({ start: "media" }) }, at: { [DASH]: 100 }, replaced: [DASH], choices: ["start"] })
      );
      const account = { [DASH]: board({ start: "kitchen" }) };
      expect(load("sam", account, { changed: { [DASH]: 300 } })).toMatchObject({ replaced: true, replacedKeys: [DASH], replacedChoices: { start: "kitchen" } });
      expect(JSON.parse(localStorage.getItem(DASH)!)).toMatchObject({ start: "kitchen" });
      expect(localStorage.getItem(PENDING_KEY)).toBeNull();
      expect(load("sam", account, { changed: { [DASH]: 300 } })).toMatchObject({ replaced: false });
    });

    // A review of the try-out's fixes: only My board was changed here, yet
    // the line named the start board too, as what's here was compared with
    // the account's, not with what it was changed from.
    it("names only the choices the open page worked out weren't kept, not what else differs from the account's", () => {
      // The account held Home and My board A; the open page changed My board
      // to B; another device chose Kitchen and My board C.
      localStorage.setItem(DASH, board({ start: "home", mine: ["b"] }));
      localStorage.setItem(
        PENDING_KEY,
        JSON.stringify({ id: "sam", keys: [DASH], base: { [DASH]: board({ start: "home", mine: ["b"] }) }, at: { [DASH]: 100 }, replaced: [DASH], choices: ["mine"] })
      );
      const boot = load("sam", { [DASH]: board({ start: "kitchen", mine: ["c"] }) }, { changed: { [DASH]: 300 } });
      expect(boot).toMatchObject({ replaced: true, replacedKeys: [DASH], replacedChoices: { mine: true } });
      expect(boot).not.toHaveProperty("replacedChoices.start");
    });

    // #1110: the units, the clock and the zone are one value, and the page
    // said only "a change to Preferences".
    it("says which of the preferences changed here weren't kept, and nothing where the account has the same", () => {
      const PREFS = "ctrlcenter:prefs";
      const prefs = (o: object) => JSON.stringify(o);
      localStorage.setItem(PREFS, prefs({ units: "metric", timeFormat: "24" }));
      waiting([PREFS], { [PREFS]: prefs({ units: "imperial" }) }, { [PREFS]: 100 });
      expect(load("sam", { [PREFS]: prefs({ units: "imperial", timezone: "Asia/Tokyo" }) }, { changed: { [PREFS]: 200 } })).toMatchObject({
        replaced: true,
        replacedKeys: [PREFS],
        replacedChoices: { prefs: ["timeFormat", "units"] },
      });
      expect(JSON.parse(localStorage.getItem(PREFS)!)).toEqual({ units: "imperial", timezone: "Asia/Tokyo" });
      // The other device chose the same units, and a zone besides.
      localStorage.setItem(PREFS, prefs({ units: "metric" }));
      waiting([PREFS], { [PREFS]: prefs({ units: "imperial" }) }, { [PREFS]: 100 });
      expect(load("sam", { [PREFS]: prefs({ units: "metric", timezone: "Asia/Tokyo" }) }, { changed: { [PREFS]: 200 } })).toMatchObject({ replaced: false });
      expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    });

    it("merges one kept through a sign-out, and in a browser that keeps its own look", () => {
      localStorage.removeItem(ACCOUNT_MARK_KEY);
      localStorage.setItem(FAV, list("visitor"));
      waiting([FAV], { [FAV]: list("plex") }, { [FAV]: 100 }, { [FAV]: list("plex", "jellyfin") });
      load("sam", { [FAV]: list("plex", "mealie") }, { changed: { [FAV]: 200 } });
      expect(localStorage.getItem(FAV)).toBe(list("plex", "mealie", "jellyfin"));
      // The dashboard follows the account there too (#1020).
      localStorage.setItem(OWN_PREFS_KEY, "sam");
      localStorage.setItem(FAV, list("plex", "nas"));
      waiting([FAV], { [FAV]: list("plex") }, { [FAV]: 100 });
      expect(load("sam", { [FAV]: list("plex", "mealie") }, { changed: { [FAV]: 200 } })).toMatchObject({ state: "own" });
      expect(localStorage.getItem(FAV)).toBe(list("plex", "mealie", "nas"));
    });
  });

  // #1362: the server draws the account's pins, and the page's script then
  // this browser's, a moment later.
  describe("what the page holds back until its script is there", () => {
    const FAV = "ctrlcenter:favorites";
    const DASH = "ctrlcenter:dashboard";
    const held = () => {
      const v = document.documentElement.getAttribute("data-catching-up");
      document.documentElement.removeAttribute("data-catching-up");
      return v;
    };
    const waits = (k: string, v: string, account: AccountPrefs) => {
      localStorage.clear();
      localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
      localStorage.setItem(k, v);
      localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: [k], base: { [k]: account[k as keyof AccountPrefs] ?? null }, at: { [k]: 100 } }));
      load("sam", account, { changed: { [k as keyof AccountPrefs]: 100 } });
      return held();
    };

    it("is the Favorites for another pin, and the board for a first one or something hidden", () => {
      expect(waits(FAV, '["plex","nas"]', { [FAV]: '["plex"]' })).toBe("pins");
      expect(waits(FAV, '["plex"]', { "ctrlcenter:theme": "dark" })).toBe("board");
      expect(waits(FAV, "[]", { [FAV]: '["plex"]' })).toBe("board");
      expect(waits(DASH, '{"hiddenApps":["nas"],"hiddenGroups":[]}', { [DASH]: '{"hiddenApps":[],"hiddenGroups":[]}' })).toBe("board");
    });

    it("is nothing with nothing of them waiting, nor for a visitor", () => {
      localStorage.setItem(FAV, '["nas"]');
      load(null);
      expect(held()).toBeNull();
      load("sam", { [FAV]: '["plex"]', [DASH]: '{"hiddenApps":["nas"],"hiddenGroups":[]}' });
      expect(held()).toBeNull();
      load("sam", { [FAV]: '["plex"]' });
      expect(held()).toBeNull();
      expect(waits("ctrlcenter:theme", "light", { "ctrlcenter:theme": "dark", [FAV]: '["plex"]' })).toBeNull();
    });
  });

  it("leaves an account's greeting name out of what it takes from a browser (#1029)", () => {
    localStorage.setItem("ctrlcenter:prefs", JSON.stringify({ greetingName: "Kitchen", units: "metric" }));
    expect(load("tess", null)).toMatchObject({ state: "upload" });
    expect(JSON.parse(localStorage.getItem("ctrlcenter:prefs")!)).toEqual({ units: "metric" });
    // The browser's own, kept for signing out, keeps it.
    load(null);
    expect(JSON.parse(localStorage.getItem("ctrlcenter:prefs")!)).toEqual({ greetingName: "Kitchen", units: "metric" });
    // A greeting name alone leaves nothing.
    localStorage.setItem("ctrlcenter:prefs", JSON.stringify({ greetingName: "Kitchen" }));
    load("tess", {});
    expect(localStorage.getItem("ctrlcenter:prefs")).toBeNull();
    // One an account took before isn't brought back, so its next change
    // leaves it out.
    load("tess", { "ctrlcenter:prefs": JSON.stringify({ greetingName: "Kitchen", units: "imperial" }) });
    expect(JSON.parse(localStorage.getItem("ctrlcenter:prefs")!)).toEqual({ units: "imperial" });
  });

  it("leaves the browser alone, and doesn't sync, when the account's copy couldn't be read (#654)", () => {
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem("ctrlcenter:theme", "light");
    expect(load("sam", null, { unavailable: true })).toBeUndefined();
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
  });
});
