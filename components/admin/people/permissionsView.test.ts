import { describe, expect, it } from "vitest";
import { permissionsUpdateSchema } from "@/lib/schema/permissions";
import { changeOf, groupAdds, toGive, withEveryone, withGroup, withMembers, type SetsDraft } from "./permissionsView";

const stock: SetsDraft = {
  everyone: ["counts", "calendarPage", "readingPage"],
  members: ["counts", "calendarPage", "readingPage", "mediaPage", "playing", "health"],
  groups: {},
};

describe("changing what people see (#1183)", () => {
  it("gives members what everyone gets, and leaves them what everyone loses", () => {
    const none: SetsDraft = { everyone: [], members: [], groups: {} };
    expect(withEveryone(none, "playing", true)).toEqual({ everyone: ["playing"], members: ["playing"], groups: {} });
    const fewer = withEveryone(stock, "calendarPage", false);
    expect(fewer.everyone).toEqual(["counts", "readingPage"]);
    expect(fewer.members).toEqual(stock.members);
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
    for (const u of [changeOf(stock, given), changeOf(given, fewer)]) expect(permissionsUpdateSchema.safeParse(u).success).toBe(true);
  });
});
