import { describe, expect, it } from "vitest";
import { SAID, goingBack, told } from "../scripts/going-back.mjs";
import { compare, fewerRows, homeFor } from "../scripts/upgrade-check.mjs";

// How the image workflow's upgrade check tells a loss (#1462). The check
// itself needs Docker: node scripts/upgrade-check.mjs --to <image>.

describe("what an upgrade lost", () => {
  const was = { apps: [{ id: "plex", name: "Plex", tags: ["tv", "films"] }, { id: "nas", url: "https://nas.example.com" }], settings: { title: "Home", home: true, note: "" } };

  it("is nothing when all of it is there, in whatever order, with more beside it", () => {
    const now = { apps: [{ id: "nas", url: "https://nas.example.com", icon: "nas" }, { ...was.apps[0] }], settings: { title: "Home", home: true, fresh: "new" }, boards: [] };
    expect(compare(was, now)).toEqual({ lost: [], changed: [] });
  });

  it("names a row that's gone, a value that is, and one that's empty now", () => {
    const now = { apps: [{ id: "plex", tags: ["tv"], name: "" }], settings: { title: "Home", home: true } };
    expect(compare(was, now)).toEqual({
      lost: ['apps[plex].name: it was "Plex"', 'apps[plex].tags[1]: it was "films"', 'apps[nas]: it was {"id":"nas","url":"https://nas.example.com"}'],
      changed: [],
    });
  });

  it("tells what holds something else apart: a new default may be meant", () => {
    expect(compare(was, { ...was, settings: { title: "Home", home: false } })).toEqual({ lost: [], changed: ["settings.home: it was true, and is false"] });
  });

  it("is a table with fewer rows, or none, but not a service that's back up", () => {
    expect(fewerRows({ buckets: 240, outages: 6, meta: 2, down_since: 3 }, { buckets: 241, outages: 5, down_since: 0 })).toEqual(["outages: 6 rows before, 5 now", "meta: 2 rows before, 0 now"]);
  });
});

describe("the home an upgrade starts from", () => {
  const releases = ["3.0", "3.9", "3.10", "3.4"];

  it("is the release's own, or the last before it", () => {
    expect(homeFor("3.10.0", releases)).toBe("3.10");
    expect(homeFor("3.10.2", releases)).toBe("3.10");
    expect(homeFor("3.9.1", releases)).toBe("3.9");
    expect(homeFor("3.8.0", releases)).toBe("3.4");
  });

  it("is the release's before it for a candidate, whose own may have been made since", () => {
    expect(homeFor("3.10.0-rc.1", releases)).toBe("3.9");
  });

  it("is the newest for a build that isn't a release", () => {
    expect(homeFor("nightly-20261230", releases)).toBe("3.10");
  });
});

describe("what going back drops (#1467)", () => {
  it("is in the site's Going back notes, in the words the check looks for", () => {
    const notes = goingBack();
    expect(SAID.map(([, words]) => words).filter((words) => !notes.includes(words))).toEqual([]);
  });

  it("is told from what the notes leave out, or don't say any more", () => {
    const table: [RegExp, string][] = [[/^settings\.weekStart:/, "Weeks start on Sunday"], [/^settings\.openApps:/, "in a new tab"]];
    const dropped = ['settings.weekStart: it was "monday"', 'settings.openApps: it was "same-tab"', 'settings.fresh: it was "new"'];
    expect(told(dropped, "Weeks start on Sunday, as before.", table)).toEqual({
      said: ['settings.weekStart ("Weeks start on Sunday")'],
      unsaid: ['settings.openApps: it was "same-tab" (the notes don\'t say "in a new tab")', 'settings.fresh: it was "new"'],
    });
  });
});
