import { describe, it, expect } from "vitest";
import { appEntry, appFeeds, feedFor, notifiedAccounts, type FollowedApp } from "./member-alerts";
import { authSchema } from "./schema/auth";

// Who is told what (#635): an app they follow and can see, down or back.
const NOW = Date.UTC(2026, 11, 5, 12);
const sam = { id: "sam", account: { id: "sam", groups: ["family"] }, isAdmin: false };
const kai = { id: "kai", account: { id: "kai", groups: [] }, isAdmin: false };
const boss = { id: "boss", account: { id: "boss", groups: [] }, isAdmin: true };
const plex: FollowedApp = { id: "plex", name: "Plex", private: false };
const nas: FollowedApp = { id: "nas", name: "NAS", private: true, audience: { groups: ["family"] } };

describe("appFeeds", () => {
  const follows = (apps: string[]) => ({ apps });

  it("tells each person of the apps they follow, and nobody else", () => {
    const feeds = appFeeds(
      [{ id: "plex", type: "down" }],
      [plex, nas],
      [sam, kai],
      new Map([
        ["sam", follows(["plex"])],
        ["kai", follows(["nas"])],
      ]),
      NOW
    );
    expect([...feeds.keys()]).toEqual(["sam"]);
    expect(feeds.get("sam")).toEqual([expect.objectContaining({ kind: "down", title: "Plex is down", app: "plex", at: NOW })]);
  });

  it("only of apps they can see now", () => {
    const choices = new Map([
      ["sam", follows(["nas"])],
      ["kai", follows(["nas"])],
      ["boss", follows(["nas"])],
    ]);
    const feeds = appFeeds([{ id: "nas", type: "down" }], [plex, nas], [sam, kai, boss], choices, NOW);
    expect([...feeds.keys()].sort()).toEqual(["boss", "sam"]);
  });

  it("leaves out warnings, and an app no longer there", () => {
    const feeds = appFeeds(
      [
        { id: "plex", type: "warning", detail: "Certificate ends in 3 days" },
        { id: "plex", type: "cleared" },
        { id: "gone", type: "down" },
      ],
      [plex],
      [sam],
      new Map([["sam", follows(["plex", "gone"])]]),
      NOW
    );
    expect(feeds.size).toBe(0);
  });
});

describe("appEntry", () => {
  it("says how long a recovered app was down", () => {
    expect(appEntry({ id: "plex", type: "up", downtime: 720 }, plex, NOW, false)).toMatchObject({
      kind: "up",
      title: "Plex is back up",
      detail: "Down for about 12 min",
    });
    expect(appEntry({ id: "plex", type: "up" }, plex, NOW, false)).not.toHaveProperty("detail");
  });

  it("gives each entry its own id", () => {
    const a = appEntry({ id: "plex", type: "down" }, plex, NOW, false);
    const b = appEntry({ id: "plex", type: "down" }, plex, NOW, false);
    expect(a?.id).not.toBe(b?.id);
  });

  // #666: a member is told why too, in the words the pages have (#1183).
  it("says why a down app's check got no answer, in full to an admin alone", () => {
    const why = (reason: string, isAdmin: boolean) => appEntry({ id: "plex", type: "down", reason }, plex, NOW, isAdmin)?.detail;
    expect(why("Connection refused", true)).toBe("Connection refused");
    expect(why("Connection refused", false)).toBe("Unreachable");
    expect(why("Timed out", false)).toBe("Not responding");
    expect(why("HTTP 502", true)).toBe("HTTP 502");
    expect(why("HTTP 502", false)).toBe("Not working");
    expect(why("HTTP 401", false)).toBe("Asks for its own sign-in");
  });
});

describe("feedFor", () => {
  it("puts an older entry's reason in plain words for anyone but an admin", () => {
    const at = NOW;
    const feed = [
      { id: "a", at, kind: "down" as const, title: "Plex is down", detail: "HTTP 502" },
      { id: "b", at, kind: "down" as const, title: "NAS is down", detail: "Connection refused" },
      { id: "d", at, kind: "down" as const, title: "Wiki is down", detail: "HTTP 403" },
      { id: "c", at, kind: "up" as const, title: "NAS is back up", detail: "Down for about 12 min" },
    ];
    expect(feedFor(feed, true)).toEqual(feed);
    const theirs = feedFor(feed, false);
    expect(theirs.map((e) => e.detail)).toEqual(["Not working", "Unreachable", "Asks for its own sign-in", "Down for about 12 min"]);
    expect(feedFor(theirs, false)).toEqual(theirs);
  });
});

describe("notifiedAccounts", () => {
  it("is every account that can sign in, as a viewer", () => {
    const auth = authSchema.parse({
      users: [
        { id: "admin", role: "admin" },
        { id: "sam", groups: ["family"] },
        { id: "off", enabled: false },
      ],
    });
    expect(notifiedAccounts(auth)).toEqual([
      { id: "admin", account: { id: "admin", groups: [] }, isAdmin: true },
      { id: "sam", account: { id: "sam", groups: ["family"] }, isAdmin: false },
    ]);
  });
});
