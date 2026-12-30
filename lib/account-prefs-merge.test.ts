import { describe, it, expect } from "vitest";
import { droppedChoices, droppedPrefs, mergeDashboardPref, sinceSent } from "./account-prefs-merge";

// #1056: Jellyfin pinned on a laptop offline, then Mealie on the phone: the
// laptop's change, older, lost to the phone's list, and Jellyfin went.
const list = (...ids: string[]) => JSON.stringify(ids);
const favorites = (base: string | null, mine: string | null, theirs: string | null) => mergeDashboardPref(true, base, mine, theirs);
const board = (d: Record<string, unknown>) => JSON.stringify({ hiddenApps: [], hiddenGroups: [], ...d });
const dashboard = (base: string | null, mine: string | null, theirs: string | null) => {
  const out = mergeDashboardPref(false, base, mine, theirs);
  return out === null ? null : JSON.parse(out);
};

describe("merging favorites three ways (#1056)", () => {
  it("keeps a pin made on each device, the waiting device's after the account's", () => {
    expect(favorites(list("plex"), list("plex", "jellyfin"), list("plex", "mealie"))).toBe(list("plex", "mealie", "jellyfin"));
    // In this device's order.
    expect(favorites(list(), list("zigbee", "nas"), list("plex"))).toBe(list("plex", "zigbee", "nas"));
  });

  it("removes what was unpinned here, though the other device still has it pinned", () => {
    expect(favorites(list("plex", "nas"), list("nas"), list("plex", "nas", "mealie"))).toBe(list("nas", "mealie"));
    // Everything unpinned here, the key removed.
    expect(favorites(list("plex"), null, list("plex", "mealie"))).toBe(list("mealie"));
  });

  it("has a pin made on both once, and gives back the account's own when it has it all", () => {
    const theirs = list("plex", "jellyfin");
    expect(favorites(list("plex"), list("plex", "jellyfin"), theirs)).toBe(theirs);
    expect(favorites(list(), list("jellyfin"), list("jellyfin", "plex"))).toBe(list("jellyfin", "plex"));
  });

  it("keeps the account's order: a reorder made here is lost", () => {
    const theirs = list("a", "b", "c", "d");
    expect(favorites(list("a", "b", "c"), list("c", "b", "a"), theirs)).toBe(theirs);
  });

  it("reads none, or what isn't a list, as nothing pinned", () => {
    expect(favorites(null, list("plex"), null)).toBe(list("plex"));
    expect(favorites("not json", list("plex"), "{}")).toBe(list("plex"));
    // Nothing left of either: the account's none stays none.
    expect(favorites(list("plex"), list(), null)).toBeNull();
  });
});

// #1110: said with a change made after a send whose answer never came.
describe("what a list was changed from, after a send that may have got there", () => {
  const after = (base: string | null, sent: string | null, mine: string | null, theirs: string | null) => favorites(sinceSent(base, sent, mine), mine, theirs);

  it("takes out what was pinned in it and unpinned since, whether or not it got there", () => {
    const [base, sent, mine] = [list("plex"), list("plex", "jellyfin"), list("plex")];
    expect(after(base, sent, mine, list("plex", "jellyfin"))).toBe(list("plex"));
    expect(after(base, sent, mine, list("plex", "jellyfin", "mealie"))).toBe(list("plex", "mealie"));
    expect(after(base, sent, mine, list("plex", "mealie"))).toBe(list("plex", "mealie"));
  });

  it("still adds what's pinned in it, and since", () => {
    const [base, sent, mine] = [list("plex"), list("plex", "jellyfin"), list("plex", "jellyfin", "nas")];
    expect(after(base, sent, mine, list("plex", "mealie"))).toBe(list("plex", "mealie", "jellyfin", "nas"));
    expect(after(base, sent, mine, list("plex", "jellyfin", "mealie"))).toBe(list("plex", "jellyfin", "mealie", "nas"));
    // Nothing pinned before.
    expect(after(null, list("nas"), null, list("nas", "plex"))).toBe(list("plex"));
  });

  it("does the same for what's hidden, and leaves the choices as they were", () => {
    const base = board({ start: "home", hiddenApps: ["a"] });
    expect(JSON.parse(sinceSent(base, board({ start: "media", hiddenApps: ["a", "b"], hiddenGroups: ["g"] }), board({ start: "media", hiddenApps: ["a"], hiddenGroups: ["g"] }))!)).toEqual({
      start: "home",
      hiddenApps: ["a", "b"],
      hiddenGroups: [],
    });
    expect(JSON.parse(sinceSent(null, board({ hiddenApps: ["b"] }), null)!)).toEqual({ hiddenApps: ["b"], hiddenGroups: [] });
  });
});

describe("merging the rest of the dashboard (#1056)", () => {
  // #1110: a start board chosen on this page isn't undone by one it hadn't
  // heard of yet; what's hidden is merged either way.
  it("keeps a choice made here just now, and only one that was", () => {
    const latest = (mine: string) => JSON.parse(mergeDashboardPref(false, board({ start: "home" }), mine, board({ start: "kitchen", hiddenApps: ["nas"] }), true)!);
    expect(latest(board({ start: "media" }))).toEqual({ hiddenApps: ["nas"], hiddenGroups: [], start: "media" });
    expect(latest(board({ start: "home", hiddenApps: ["plex"] }))).toEqual({ hiddenApps: ["nas", "plex"], hiddenGroups: [], start: "kitchen" });
  });

  it("merges hidden apps and groups as sets", () => {
    expect(
      dashboard(
        board({ hiddenApps: ["a"], hiddenGroups: ["g1"] }),
        // Here: b hidden too, and group g2.
        board({ hiddenApps: ["a", "b"], hiddenGroups: ["g1", "g2"] }),
        // There: a shown again, and g1 shown, g3 hidden.
        board({ hiddenApps: ["c"], hiddenGroups: ["g3"] })
      )
    ).toEqual({ hiddenApps: ["c", "b"], hiddenGroups: ["g3", "g2"] });
    // Shown here, though still hidden there.
    expect(dashboard(board({ hiddenApps: ["a", "b"] }), board({ hiddenApps: ["b"] }), board({ hiddenApps: ["a", "b", "c"] }))).toEqual({
      hiddenApps: ["b", "c"],
      hiddenGroups: [],
    });
  });

  it("keeps the account's start board and My board where both changed them, else whichever side did", () => {
    const base = board({ start: "home", mine: ["clock"] });
    // Both changed: the account's.
    expect(dashboard(base, board({ start: "media", mine: ["weather"] }), board({ start: "kitchen", mine: ["calendar"] }))).toMatchObject({
      start: "kitchen",
      mine: ["calendar"],
    });
    // Only here: this device's.
    expect(dashboard(base, board({ start: "media", mine: ["weather"] }), base)).toMatchObject({ start: "media", mine: ["weather"] });
    // Only there: the account's, even taken away.
    expect(dashboard(base, base, board({}))).toEqual({ hiddenApps: [], hiddenGroups: [] });
    // Taken away here, left there.
    expect(dashboard(base, board({ hiddenApps: ["x"] }), board({ start: "home", mine: ["clock"], hiddenApps: ["y"] }))).toEqual({
      hiddenApps: ["y", "x"],
      hiddenGroups: [],
    });
  });

  it("gives back the account's own when it has it all, and none for nothing hidden or chosen", () => {
    const theirs = JSON.stringify({ start: "kitchen", hiddenGroups: ["g"], hiddenApps: ["a"] });
    expect(mergeDashboardPref(false, board({}), board({ hiddenApps: ["a"] }), theirs)).toBe(theirs);
    expect(mergeDashboardPref(false, board({ hiddenApps: ["a"] }), null, board({ hiddenApps: ["a"] }))).toBeNull();
    expect(mergeDashboardPref(false, board({ hiddenApps: ["a"] }), board({}), null)).toBeNull();
  });

  it("runs as script on its own, with nothing from outside it", () => {
    const run = new Function(`return (${mergeDashboardPref.toString()})(true, '["a"]', '["a","b"]', '["c","a"]', null)`);
    expect(run()).toBe(list("c", "a", "b"));
  });
});

// The try-out of #1056: a start board chosen offline lost to the phone's,
// and the page said only "Saved to your account".
describe("knowing a single choice made here wasn't kept", () => {
  const base = board({ start: "home", mine: ["clock"] });
  const merged = (mine: string, theirs: string) => mergeDashboardPref(false, base, mine, theirs);

  it("says so when both changed the start board or My board, and the account's stayed", () => {
    const mine = board({ start: "media" });
    expect(droppedChoices(base, mine, merged(mine, board({ start: "kitchen", mine: ["clock"] })))).toEqual(["start"]);
    const mine2 = board({ start: "home", mine: ["weather"] });
    expect(droppedChoices(base, mine2, merged(mine2, board({ start: "home", mine: ["calendar"] })))).toEqual(["mine"]);
    // Taken away here, and changed there.
    const none = board({ mine: ["clock"] });
    expect(droppedChoices(base, none, merged(none, board({ start: "kitchen", mine: ["clock"] })))).toEqual(["start"]);
    // Both, named.
    const both = board({ start: "media", mine: ["weather"] });
    expect(droppedChoices(base, both, merged(both, board({ start: "kitchen", mine: ["calendar"] })))).toEqual(["start", "mine"]);
  });

  it("doesn't when only one side changed it, both chose the same, or only what's hidden changed", () => {
    const mine = board({ start: "media", mine: ["clock"] });
    expect(droppedChoices(base, mine, merged(mine, base))).toEqual([]);
    expect(droppedChoices(base, mine, merged(mine, board({ start: "media", mine: ["clock"], hiddenApps: ["x"] })))).toEqual([]);
    expect(droppedChoices(base, base, merged(base, board({ start: "kitchen" })))).toEqual([]);
    const hid = board({ start: "home", mine: ["clock"], hiddenApps: ["a"] });
    expect(droppedChoices(base, hid, merged(hid, board({ start: "kitchen", mine: ["clock"] })))).toEqual([]);
    // My board's ids as the merge keeps them, each once.
    expect(droppedChoices(base, board({ start: "home", mine: ["clock", "w", "w"] }), board({ start: "home", mine: ["clock", "w"] }))).toEqual([]);
    expect(droppedChoices(null, null, null)).toEqual([]);
  });

  it("runs as script on its own, with nothing from outside it", () => {
    const run = new Function(`return (${droppedChoices.toString()})('{"start":"a"}', '{"start":"b"}', '{"start":"c"}')`);
    expect(run()).toEqual(["start"]);
  });
});

// The preferences are one value (#1110): a change to the units lost with
// another device's to the time zone, and the page said "Preferences".
describe("knowing which of the preferences changed here weren't kept", () => {
  const text = (o: Record<string, unknown>) => JSON.stringify(o);
  const base = text({ timezone: "Europe/Paris", units: "metric" });

  it("names those changed here that the account has another way", () => {
    const phone = text({ timezone: "Asia/Tokyo", units: "metric" });
    expect(droppedPrefs(base, text({ timezone: "Europe/Paris", units: "imperial" }), phone)).toEqual(["units"]);
    expect(droppedPrefs(base, text({ timezone: "Europe/Berlin", timeFormat: "24h" }), phone)).toEqual(["timezone", "timeFormat", "units"]);
    // Taken away here.
    expect(droppedPrefs(base, text({ timezone: "Europe/Paris" }), base)).toEqual(["units"]);
    const here = { label: "Osaka", latitude: 34.7, longitude: 135.5 };
    expect(droppedPrefs(base, text({ timezone: "Europe/Paris", units: "metric", location: { ...here, source: "manual" } }), phone)).toEqual(["location"]);
  });

  it("leaves out what's the same there, what wasn't changed here, and a place guessed from the connection", () => {
    const mine = text({ timezone: "Europe/Paris", units: "imperial" });
    expect(droppedPrefs(base, mine, text({ timezone: "Asia/Tokyo", units: "imperial" }))).toEqual([]);
    expect(droppedPrefs(base, base, text({ timezone: "Asia/Tokyo" }))).toEqual([]);
    expect(droppedPrefs(base, text({ timezone: "Europe/Paris", units: "metric", location: { label: "Osaka", source: "ip" } }), base)).toEqual([]);
    expect(droppedPrefs(null, null, null)).toEqual([]);
    expect(droppedPrefs("{", "[]", "x")).toEqual([]);
  });

  it("runs as script on its own, with nothing from outside it", () => {
    const run = new Function(`return (${droppedPrefs.toString()})('{"units":"metric"}', '{"units":"imperial"}', '{"units":"metric","timeFormat":"24h"}')`);
    expect(run()).toEqual(["units"]);
  });
});
