import { describe, it, expect } from "vitest";
import { droppedChoice, mergeDashboardPref } from "./account-prefs-merge";

// #1056: Jellyfin pinned on a laptop offline, then Mealie on the phone: the
// laptop's change, older, lost to the phone's list, and Jellyfin went.
const list = (...ids: string[]) => JSON.stringify(ids);
const favorites = (base: string | null, mine: string | null, theirs: string | null, dashboard: string | null = null) =>
  mergeDashboardPref(true, base, mine, theirs, dashboard);
const board = (d: Record<string, unknown>) => JSON.stringify({ hiddenApps: [], hiddenGroups: [], ...d });
const dashboard = (base: string | null, mine: string | null, theirs: string | null) => {
  const out = mergeDashboardPref(false, base, mine, theirs, null);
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

  it("leaves out an app the dashboard hides, as hiding unpins", () => {
    expect(favorites(list(), list("nas"), list("plex"), board({ hiddenApps: ["nas"] }))).toBe(list("plex"));
    // Hidden on the other device, still pinned there too.
    expect(favorites(list("plex"), list("plex", "nas"), list("plex", "mealie"), board({ hiddenApps: ["mealie"] }))).toBe(list("plex", "nas"));
  });

  it("reads none, or what isn't a list, as nothing pinned", () => {
    expect(favorites(null, list("plex"), null)).toBe(list("plex"));
    expect(favorites("not json", list("plex"), "{}")).toBe(list("plex"));
    // Nothing left of either: the account's none stays none.
    expect(favorites(list("plex"), list(), null)).toBeNull();
  });
});

describe("merging the rest of the dashboard (#1056)", () => {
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
    expect(mergeDashboardPref(false, board({}), board({ hiddenApps: ["a"] }), theirs, null)).toBe(theirs);
    expect(mergeDashboardPref(false, board({ hiddenApps: ["a"] }), null, board({ hiddenApps: ["a"] }), null)).toBeNull();
    expect(mergeDashboardPref(false, board({ hiddenApps: ["a"] }), board({}), null, null)).toBeNull();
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
  const merged = (mine: string, theirs: string) => mergeDashboardPref(false, base, mine, theirs, null);

  it("says so when both changed the start board or My board, and the account's stayed", () => {
    const mine = board({ start: "media" });
    expect(droppedChoice(base, mine, merged(mine, board({ start: "kitchen", mine: ["clock"] })))).toBe(true);
    const mine2 = board({ start: "home", mine: ["weather"] });
    expect(droppedChoice(base, mine2, merged(mine2, board({ start: "home", mine: ["calendar"] })))).toBe(true);
    // Taken away here, and changed there.
    const none = board({ mine: ["clock"] });
    expect(droppedChoice(base, none, merged(none, board({ start: "kitchen", mine: ["clock"] })))).toBe(true);
  });

  it("doesn't when only one side changed it, both chose the same, or only what's hidden changed", () => {
    const mine = board({ start: "media", mine: ["clock"] });
    expect(droppedChoice(base, mine, merged(mine, base))).toBe(false);
    expect(droppedChoice(base, mine, merged(mine, board({ start: "media", mine: ["clock"], hiddenApps: ["x"] })))).toBe(false);
    expect(droppedChoice(base, base, merged(base, board({ start: "kitchen" })))).toBe(false);
    const hid = board({ start: "home", mine: ["clock"], hiddenApps: ["a"] });
    expect(droppedChoice(base, hid, merged(hid, board({ start: "kitchen", mine: ["clock"] })))).toBe(false);
    // My board's ids as the merge keeps them, each once.
    expect(droppedChoice(base, board({ start: "home", mine: ["clock", "w", "w"] }), board({ start: "home", mine: ["clock", "w"] }))).toBe(false);
    expect(droppedChoice(null, null, null)).toBe(false);
  });

  it("runs as script on its own, with nothing from outside it", () => {
    const run = new Function(`return (${droppedChoice.toString()})('{"start":"a"}', '{"start":"b"}', '{"start":"c"}')`);
    expect(run()).toBe(true);
  });
});
