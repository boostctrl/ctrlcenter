import { describe, expect, it } from "vitest";
import { permissionsUpdateSchema } from "@/lib/schema/permissions";
import { changeOf, groupAdds, membersHave, rebased, toGive, withEveryone, withGroup, withMembers, type SetsDraft } from "./permissionsView";

const stock: SetsDraft = {
  everyone: ["counts", "calendarPage", "readingPage"],
  members: ["counts", "calendarPage", "readingPage", "mediaPage", "playing", "health"],
  groups: {},
};

describe("changing what people see (#1183)", () => {
  it("gives members what everyone gets, and leaves them what everyone loses", () => {
    const none: SetsDraft = { everyone: [], members: [], groups: {} };
    const ticked = withEveryone(none, "playing", true);
    expect([ticked.everyone, membersHave(ticked)]).toEqual([["playing"], ["playing"]]);
    expect(changeOf(none, ticked)).toEqual({ everyone: ["playing"], members: ["playing"] });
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
    const given = withGroup(fewer, "family", ["playing"]);
    expect(groupAdds(given, "family")).toEqual(["playing"]);
    expect(groupAdds(given, "constructor")).toEqual([]);
    // Members get it too, and lose it again: the group has it still.
    const both = withMembers(given, "playing", true);
    expect(groupAdds(both, "family")).toEqual([]);
    expect(groupAdds(withMembers(withGroup(both, "family", ["health"]), "playing", false), "family")).toEqual(["playing", "health"]);
    expect(withGroup(given, "family", []).groups).toEqual({});
  });

  it("sends what changed, as the server takes it, and nothing when it's as it was", () => {
    expect(changeOf(stock, structuredClone(stock))).toBeNull();
    expect(changeOf(stock, withEveryone(withEveryone(stock, "health", true), "health", false))).toBeNull();
    const fewer = withMembers(stock, "playing", false);
    expect(changeOf(stock, fewer)).toEqual({ everyone: fewer.everyone, members: fewer.members });
    const given = withGroup(fewer, "family", ["playing"]);
    expect(changeOf(fewer, given)).toEqual({ groups: { family: ["playing"] } });
    expect(changeOf(given, fewer)).toEqual({ groups: { family: null } });
    const all = withEveryone(given, "playing", true);
    expect(toGive(all)).toEqual([]);
    expect(groupAdds(all, "family")).toEqual([]);
    for (const u of [changeOf(stock, given), changeOf(given, fewer)]) expect(permissionsUpdateSchema.safeParse(u).success).toBe(true);
  });

  it("makes a draft's changes to the sets as they are now", () => {
    const from: SetsDraft = { everyone: ["counts"], members: ["counts"], groups: { ops: ["playing"], kids: ["playing"] } };
    const draft = withGroup(withGroup(withMembers(from, "health", true), "ops", []), "crew", ["mediaPage"]);
    expect(rebased({ from, draft }, from, ["ops", "kids", "crew"])).toEqual(draft);
    // Another admin gave everyone the calendar and kids nothing, and crew was
    // removed.
    const stored: SetsDraft = { everyone: ["counts", "calendarPage"], members: ["counts", "calendarPage"], groups: { ops: ["playing"] } };
    const now = rebased({ from, draft }, stored, ["ops", "kids"]);
    expect(now).toEqual({ everyone: ["counts", "calendarPage"], members: ["counts", "calendarPage", "health"], groups: {} });
    expect(changeOf(stored, now)).toEqual({ everyone: ["counts", "calendarPage"], members: ["counts", "calendarPage", "health"], groups: { ops: null } });
  });

  it("leaves what another admin took away meanwhile taken away", () => {
    const draft = withGroup(withEveryone(stock, "health", true), "family", ["playing"]);
    const less: SetsDraft = { everyone: ["counts"], members: ["counts", "readingPage"], groups: { family: ["mediaPage"] } };
    expect(rebased({ from: stock, draft }, less, ["family"])).toEqual({
      everyone: ["counts", "health"],
      members: ["counts", "readingPage"],
      groups: { family: ["mediaPage", "playing"] },
    });
  });
});
