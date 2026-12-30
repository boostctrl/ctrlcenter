import { mkdtemp, readFile, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { accessOf, changeInWords, keepMediaWho, reachOf, signedInAccess, setMediaWho, setsOf, withMediaWho } from "./permissions";
import { PERMISSIONS, permissionsUpdateSchema, readPermissions, unreadPermissions, type PermissionSets } from "./schema/permissions";
import { configReadSchema, importListError } from "./schema";
import { removeGroup, renameGroup, accountGroups } from "./account-groups";
import type { Viewing } from "./visibility";

const member = (...groups: string[]): Viewing => ({ account: { id: "sam", groups }, isAdmin: false });
const admin: Viewing = { account: { id: "admin", groups: [] }, isAdmin: true };
const site = (permissions?: PermissionSets, who: "members" | "everyone" = "members") => ({ auth: { permissions }, settings: { media: { who } } });
const can = (s: ReturnType<typeof site>, v: Viewing | null) => [...accessOf(s, v).can].sort();
const names = (...p: string[]) => [...p].sort();

describe("the permission sets (#1183)", () => {
  it("give each viewer what they saw before there were sets", () => {
    expect(can(site(), null)).toEqual(names("counts", "calendarPage", "readingPage"));
    expect(can(site(), member("family"))).toEqual(names(...PERMISSIONS));
    expect(can(site(undefined, "everyone"), null)).toEqual(names("counts", "calendarPage", "readingPage", "mediaPage"));
    expect(can(site(), admin)).toEqual(names(...PERMISSIONS));
  });

  it("nest: a member has what a visitor has, whatever Members' own set says", () => {
    const s = site({ everyone: ["counts", "playing"], members: [] });
    expect(can(s, null)).toEqual(names("counts", "playing"));
    expect(can(s, member())).toEqual(names("counts", "playing"));
  });

  it("add a group's set to Members', and every group's of someone in several", () => {
    const s = site({ everyone: ["counts"], members: ["calendarPage"], groups: { family: "members", friends: ["playing"], crew: ["health"] } });
    expect(can(s, member("family"))).toEqual(names("counts", "calendarPage"));
    expect(can(s, member("friends", "crew", "unknown"))).toEqual(names("counts", "calendarPage", "playing", "health"));
    // What signing in could give: whichever group they turn out to be in.
    expect([...signedInAccess(s).can].sort()).toEqual(names("counts", "calendarPage", "playing", "health"));
    // A group named as something every object has isn't one with a set.
    expect(can(s, member("constructor"))).toEqual(names("counts", "calendarPage"));
  });

  it("never take anything from an admin", () => {
    expect(can(site({ everyone: [], members: [], groups: {} }), admin)).toEqual(names(...PERMISSIONS));
  });
});

describe("who has one, at the widest", () => {
  it("is everyone, members, some groups or the admins alone", () => {
    const sets = setsOf(site({ everyone: ["counts"], members: ["playing"], groups: { family: ["health", "playing"], crew: "members" } }));
    expect(PERMISSIONS.map((p) => reachOf(sets, p))).toEqual(["everyone", "admins", "admins", "admins", "admins", "members", "groups"]);
  });
});

describe("a change, for the security log", () => {
  it("says who got and lost what", () => {
    expect(changeInWords({ everyone: { give: ["health"], take: ["readingPage"] }, groups: { ops: { take: ["playing"] } } })).toBe(
      "everyone got Health and lost Reading page; the group ops lost What’s playing",
    );
  });
});

describe("a mistake in the file", () => {
  it("gives nothing, and never the default", () => {
    for (const bad of [null, "all", 3, ["counts"]]) expect(can(site(readPermissions(bad)), member())).toEqual([]);
    for (const bad of [null, "counts", { counts: true }]) expect(can(site(readPermissions({ everyone: bad })), null)).toEqual([]);
    expect(can(site(readPermissions({ everyone: ["counts", "hosts", 7, null] })), null)).toEqual(["counts"]);
    expect(readPermissions({ groups: { family: "admins", "Not a name": ["counts"] } })).toEqual({ groups: { family: [] } });
  });

  it("is named for the Overview, and refuses an import", () => {
    const file = { everyone: ["counts", "hosts"], members: "all", groups: { family: "admins", friends: "members" }, admins: [] };
    expect(unreadPermissions(file).map((u) => u.what)).toEqual([
      "auth.permissions.everyone, item 2",
      "auth.permissions.members",
      "auth.permissions.admins",
      "auth.permissions.groups.family",
    ]);
    expect(unreadPermissions(undefined)).toEqual([]);
    expect(importListError({ auth: { permissions: file } })).toMatch(/permission sets in that file/);
    expect(importListError({ auth: { permissions: { everyone: [] } } })).toBeNull();
  });

  it("reads through the config's own schema: absent is the default, empty is nothing", () => {
    const read = (auth: unknown) => configReadSchema.parse({ auth }).auth.permissions;
    expect(read({})).toBeUndefined();
    expect(read({ permissions: null })).toEqual({ everyone: [], members: [] });
    expect(read({ permissions: {} })).toEqual({});
    expect(read({ permissions: { everyone: null } })).toEqual({ everyone: [] });
  });

  it("is refused from the admin's page", () => {
    const give = ["counts"];
    for (const bad of [{ everyone: { give: ["hosts"] } }, { admins: { give } }, { members: give }, { members: {} }, { everyone: { give, set: give } }, { groups: { family: null } }, { groups: { "Not a name": { give } } }])
      expect(permissionsUpdateSchema.safeParse(bad).success).toBe(false);
    expect(permissionsUpdateSchema.parse({ members: { give: ["health", "playing", "health"] } })).toEqual({ members: { give: ["playing", "health"] } });
  });
});

describe("a group's set", () => {
  const config = (groups: PermissionSets["groups"]) => configReadSchema.parse({ auth: { groups: ["family", "friends"], permissions: { groups } } });

  it("follows the group's new name, and goes with the group", () => {
    const c = config({ family: ["playing"] });
    renameGroup(c, "family", "home");
    expect(c.auth.permissions?.groups).toEqual({ home: ["playing"] });
    removeGroup(c, "home");
    expect(c.auth.permissions?.groups).toEqual({});
  });

  it("isn't given to a group that was there already", () => {
    const c = config({ family: ["playing"] });
    renameGroup(c, "family", "friends");
    expect(c.auth.permissions?.groups).toEqual({});
  });

  it("makes its name a group", () => {
    expect(accountGroups(config({ crew: ["health"] }))).toEqual(["crew", "family", "friends"]);
  });
});

describe("the Media page's setting, in step with the sets", () => {
  let dir: string;
  let config: typeof import("./config");
  const file = () => path.join(dir, "config.yaml");
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "ctrl-permissions-"));
    vi.stubEnv("CONFIG_PATH", file());
    vi.resetModules();
    config = await import("./config");
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });
  const start = (yaml: string) => writeFile(file(), `schemaVersion: 3\n${yaml}`);

  it("is Everyone's default until there's a set, and leaves the file alone", async () => {
    const text = "settings:\n  media:\n    enabled: true\n    who: everyone\n";
    await start(text);
    const c = await config.readConfigInternal();
    expect(setsOf(c).everyone).toContain("mediaPage");
    expect(await readFile(file(), "utf8")).toBe(`schemaVersion: 3\n${text}`);
  });

  it("goes by the set where there is one, and a save writes it for 3.9", async () => {
    await start("settings:\n  media:\n    enabled: true\nauth:\n  permissions:\n    everyone: [counts, mediaPage]\n");
    expect((await config.readConfigInternal()).settings.media.who).toBe("everyone");
    await config.updateSettings({ title: "Home" });
    expect(await readFile(file(), "utf8")).toMatch(/who: everyone/);
  });

  it("changes the sets when it's changed on the Media page's own settings", async () => {
    await start("auth:\n  permissions:\n    everyone: [counts]\n    members: []\n");
    await config.updateSettings({ media: { who: "everyone" } });
    let c = await config.readConfigInternal();
    expect(c.auth.permissions).toEqual({ everyone: ["counts", "mediaPage"], members: ["mediaPage"] });
    await config.updateSettings({ media: { who: "members" } });
    c = await config.readConfigInternal();
    expect(accessOf(c, null).can.has("mediaPage")).toBe(false);
    expect(accessOf(c, member()).can.has("mediaPage")).toBe(true);
  });

  it("a restore brings the file's sets, and one from before them keeps those here", async () => {
    await start("auth:\n  permissions:\n    everyone: [counts, mediaPage]\n    members: [health]\n");
    const before = await config.readConfigInternal();
    await config.replaceConfig({ schemaVersion: 3, settings: { media: { who: "members" } } });
    let c = await config.readConfigInternal();
    expect(c.auth.permissions?.everyone).toEqual(["counts"]);
    expect(c.auth.permissions?.members).toEqual(["mediaPage", "health"]);
    await config.replaceConfig({ schemaVersion: 3, auth: { permissions: before.auth.permissions } });
    c = await config.readConfigInternal();
    expect(c.auth.permissions).toEqual({ everyone: ["counts", "mediaPage"], members: ["health"] });
    expect(c.settings.media.who).toBe("everyone");
  });

  it("a restore from when each was its default puts that back", async () => {
    await start("auth:\n  permissions:\n    everyone: [counts, playing, health]\n    groups:\n      kids: [playing]\n");
    await config.replaceConfig({ schemaVersion: 3, settings: { media: { who: "everyone" } }, auth: { permissions: {} } });
    const c = await config.readConfigInternal();
    expect(c.auth.permissions).toBeUndefined();
    expect(c.settings.media.who).toBe("everyone");
    expect(await readFile(file(), "utf8")).not.toMatch(/permissions/);
  });

  it("a save keeps a set by a name it doesn't know, and changing another one does", async () => {
    await start("auth:\n  permissions:\n    member: [playing] # a typo\n    everyone: [counts, helth]\n    groups:\n      Not a name: [health]\n      kids: [playing]\n");
    await config.updateSettings({ title: "Home" });
    await config.updatePermissions({ groups: { kids: { give: ["health"], take: ["playing"] } } });
    const text = await readFile(file(), "utf8");
    expect(text).toMatch(/member: \[ ?playing ?\] # a typo/);
    expect(text).toMatch(/everyone: \[ ?counts, helth ?\]/);
    expect(text).toMatch(/Not a name: \[ ?health ?\]/);
    expect((await config.readConfigInternal()).auth.permissions).toEqual({ everyone: ["counts"], groups: { kids: ["health"] } });
  });

  it("an admin's page changes the sets it holds as the server does", () => {
    for (const permissions of [undefined, { everyone: ["counts"], members: [] }, { everyone: ["mediaPage"], members: [] }, { members: [] }] as (PermissionSets | undefined)[]) {
      const c = configReadSchema.parse({ auth: permissions ? { permissions } : {} });
      keepMediaWho(c);
      const was = c.settings.media.who;
      const who = was === "everyone" ? "members" : "everyone";
      const held = setsOf(c);
      setMediaWho(c, who);
      expect(withMediaWho(held, who)).toEqual(setsOf(c));
      expect(withMediaWho(held, was)).toBe(held);
    }
  });

  it("setMediaWho with no sets changes the setting alone", async () => {
    const c = configReadSchema.parse({});
    setMediaWho(c, "everyone");
    expect(c.auth.permissions).toBeUndefined();
    expect(c.settings.media.who).toBe("everyone");
  });
});
