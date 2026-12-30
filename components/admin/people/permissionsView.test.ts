import { describe, expect, it } from "vitest";
import { permissionsUpdateSchema } from "@/lib/schema/permissions";
import { changeOf, comesTo, groupAdds, isDefault, membersHave, rebased, toGive, withDefaults, withEveryone, withGroup, withMembers, withoutCounts, type SetsDraft } from "./permissionsView";

const stock: SetsDraft = {
  everyone: ["counts", "calendarPage", "readingPage"],
  members: ["counts", "calendarPage", "readingPage", "fullArticles", "mediaPage", "playing", "health"],
  groups: {},
};

describe("changing what people see (#1183)", () => {
  it("gives members what everyone gets, and leaves them what everyone loses", () => {
    const none: SetsDraft = { everyone: [], members: [], groups: {} };
    const ticked = withEveryone(none, "playing", true);
    expect([ticked.everyone, membersHave(ticked)]).toEqual([["playing"], ["playing"]]);
    expect(changeOf(none, ticked)).toEqual({ everyone: { give: ["playing"] } });
    // Unticked again, members are as they were: they never had it alone.
    expect(changeOf(none, withEveryone(ticked, "playing", false))).toBeNull();
    const fewer = withEveryone(stock, "calendarPage", false);
    expect(fewer.everyone).toEqual(["counts", "readingPage"]);
    expect(membersHave(fewer)).toEqual(stock.members);
    // Theirs to lose then, and not before.
    expect(withMembers(stock, "calendarPage", false)).toBe(stock);
    expect(withMembers(fewer, "calendarPage", false).members).not.toContain("calendarPage");
  });

  it("lets a group add what members don't have, and keeps what it was given", () => {
    expect(toGive(stock)).toEqual([]);
    const fewer = withMembers(withMembers(stock, "playing", false), "health", false);
    expect(toGive(fewer)).toEqual(["playing", "health"]);
    const given = withGroup(fewer, "family", "playing", true);
    expect(groupAdds(given, "family")).toEqual(["playing"]);
    expect(groupAdds(given, "constructor")).toEqual([]);
    // Members get it too, and lose it again: the group has it still.
    const both = withMembers(given, "playing", true);
    expect(groupAdds(both, "family")).toEqual([]);
    expect(groupAdds(withMembers(withGroup(both, "family", "health", true), "playing", false), "family")).toEqual(["playing", "health"]);
    expect(withGroup(given, "family", "playing", false).groups).toEqual({});
  });

  it("sends what changed, as the server takes it, and nothing when it's as it was", () => {
    expect(changeOf(stock, structuredClone(stock))).toBeNull();
    expect(changeOf(stock, withEveryone(withEveryone(stock, "health", true), "health", false))).toBeNull();
    const fewer = withMembers(stock, "playing", false);
    expect(changeOf(stock, fewer)).toEqual({ members: { take: ["playing"] } });
    const given = withGroup(fewer, "family", "playing", true);
    expect(changeOf(fewer, given)).toEqual({ groups: { family: { give: ["playing"] } } });
    expect(changeOf(given, fewer)).toEqual({ groups: { family: { take: ["playing"] } } });
    const all = withEveryone(given, "playing", true);
    expect(toGive(all)).toEqual([]);
    expect(groupAdds(all, "family")).toEqual([]);
    for (const u of [changeOf(stock, given), changeOf(given, fewer)]) expect(permissionsUpdateSchema.safeParse(u).success).toBe(true);
  });

  it("makes a draft's changes to the sets as they are now", () => {
    const from: SetsDraft = { everyone: ["counts"], members: ["counts"], groups: { ops: ["playing"], kids: ["playing"] } };
    const draft = withGroup(withGroup(withMembers(from, "health", true), "ops", "playing", false), "crew", "mediaPage", true);
    expect(rebased({ from, draft }, from, ["ops", "kids", "crew"])).toEqual(draft);
    // Another admin gave everyone the calendar and kids nothing, and crew was
    // removed.
    const stored: SetsDraft = { everyone: ["counts", "calendarPage"], members: ["counts", "calendarPage"], groups: { ops: ["playing"] } };
    const now = rebased({ from, draft }, stored, ["ops", "kids"]);
    expect(now).toEqual({ everyone: ["counts", "calendarPage"], members: ["counts", "calendarPage", "health"], groups: {} });
    expect(changeOf(stored, now)).toEqual({ members: { give: ["health"] }, groups: { ops: { take: ["playing"] } } });
  });

  it("leaves what another admin took away meanwhile taken away", () => {
    const draft = withGroup(withEveryone(stock, "health", true), "family", "playing", true);
    const less: SetsDraft = { everyone: ["counts"], members: ["counts", "readingPage"], groups: { family: ["mediaPage"] } };
    expect(rebased({ from: stock, draft }, less, ["family"])).toEqual({
      everyone: ["counts", "health"],
      members: ["counts", "readingPage"],
      groups: { family: ["mediaPage", "playing"] },
    });
  });

  it("goes back to the defaults, leaving each group its own", () => {
    const given = withGroup(withEveryone(withMembers(stock, "health", false), "calendarPage", false), "family", "health", true);
    expect([isDefault(stock), isDefault(given)]).toEqual([true, false]);
    expect(withDefaults(given)).toEqual({ ...stock, groups: given.groups });
  });

  // They add to a tile that shows its counts.
  it("knows whose What's playing and Health do nothing", () => {
    expect(withoutCounts(stock)).toEqual([]);
    const none: SetsDraft = { everyone: [], members: ["playing"], groups: { ops: ["health"], crew: ["counts"] } };
    expect(withoutCounts(none)).toEqual(["members"]);
    expect(withoutCounts({ ...none, members: [] })).toEqual(["ops"]);
    expect(withoutCounts({ ...none, everyone: ["health"] })).toEqual(["everyone"]);
    expect([comesTo(["playing", "mediaPage"]), comesTo(["counts", "playing"])]).toEqual([["mediaPage"], ["counts", "playing"]]);
  });

  it("knows an article is read on the Reading page (#1437)", () => {
    expect([comesTo(["fullArticles", "mediaPage"]), comesTo(["readingPage", "fullArticles"])]).toEqual([["mediaPage"], ["readingPage", "fullArticles"]]);
  });
});
