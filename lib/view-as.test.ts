import { describe, it, expect, beforeAll, vi } from "vitest";
import { adminSession, memberSession, otherAdminSession, useScratchConfig } from "@/lib/testing/routes";

// View as (#786): the config as a member reads it, for the signed-in admin
// alone.
const jar = { session: "" };
vi.mock("next/headers", () => ({
  cookies: async () => {
    const { SESSION_COOKIE_NAME } = await import("./auth");
    return { get: (name: string) => (name === SESSION_COOKIE_NAME && jar.session ? { value: jar.session } : undefined) };
  },
  headers: async () => new Headers(),
}));

let readConfigAs: typeof import("./api-auth").readConfigAs;
let admin: string;
let member: string;

beforeAll(async () => {
  await useScratchConfig();
  ({ readConfigAs } = await import("./api-auth"));
  const { mutate } = await import("./config/store");
  const { appItemSchema, boardSchema, newInstance } = await import("./schema");
  admin = await adminSession();
  member = await memberSession("jordan", ["family"]);
  await otherAdminSession("kim");
  await mutate((c) => {
    c.boards = [
      boardSchema.parse({ id: "home", name: "Home", visibility: "public", layout: { sections: [] } }),
      boardSchema.parse({ id: "infra", name: "Infrastructure", visibility: "private", layout: { sections: [] } }),
      boardSchema.parse({ id: "family", name: "Family", visibility: "private", audience: { groups: ["family"] }, layout: { sections: [{ widget: "chores" }] } }),
      // Theirs, with nothing on it yet (#1193).
      boardSchema.parse({ id: "garden", name: "Garden", visibility: "public", layout: { sections: [] } }),
    ];
    c.widgets = [...c.widgets, newInstance("notes", "chores"), newInstance("notes", "hello")];
    c.boards[0].layout.sections = boardSchema.parse({ id: "x", layout: { sections: [{ widget: "hello" }] } }).layout.sections;
    c.apps = [
      appItemSchema.parse({ id: "plex", name: "Plex", url: "http://plex.lan", private: false }),
      appItemSchema.parse({ id: "proxmox", name: "Proxmox", url: "http://pve.lan", private: true }),
      appItemSchema.parse({ id: "photos", name: "Photos", url: "http://photos.lan", private: true, audience: { users: ["jordan"] } }),
    ];
  });
});

describe("View as (#786)", () => {
  it("reads the config with the member's visibility, for an admin", async () => {
    jar.session = admin;
    const as = await readConfigAs("jordan");
    expect(as?.isAdmin).toBe(false);
    expect(as?.viewer?.account.id).toBe("jordan");
    expect(as?.config.apps.map((a) => a.id)).toEqual(["plex", "photos"]);
    expect(as?.hidden).toBe(1);
    const { visibleBoards } = await import("./nav");
    expect(visibleBoards(as!.config.boards, as!.viewer).map((b) => b.id)).toEqual(["home", "family"]);
  });

  // #1193: a wall tablet stays on a board while it's rebuilt.
  it("keeps an empty board for a kiosk alone", async () => {
    jar.session = "";
    const { readPublicConfig } = await import("./api-auth");
    const ids = async (opts: Parameters<typeof readPublicConfig>[1]) => (await readPublicConfig(undefined, opts)).config.boards.map((b) => b.id);
    expect(await ids({})).not.toContain("garden");
    expect(await ids({ visitor: true, emptyBoards: true })).toContain("garden");
  });

  // #1330: a board of nothing but these says they're for someone else.
  it("names the cards with nothing left for whoever is looking, never to an admin", async () => {
    const { readPublicConfig } = await import("./api-auth");
    const { mutate } = await import("./config/store");
    const { widgetInstanceSchema } = await import("./schema");
    const only = (id: string, app: string) => widgetInstanceSchema.parse({ id, type: "status", filter: { apps: [app] } });
    await mutate((c) => {
      c.widgets = [...c.widgets, only("pve-up", "proxmox"), only("photos-up", "photos"), only("plex-up", "plex")];
      for (const a of c.apps) a.monitor = true;
    });
    jar.session = admin;
    expect((await readPublicConfig()).emptied).toEqual([]);
    // A wall screen is read as a visitor, whoever is signed in. Admins' own
    // is named to nobody: "Sign in to see its cards" would give it away, and
    // a member would find none.
    expect((await readPublicConfig(undefined, { visitor: true })).emptied).toEqual(["photos-up"]);
    expect((await readConfigAs("jordan"))?.emptied).toEqual([]);
  });

  it("names in an announcement only the apps its reader sees", async () => {
    const { readPublicConfig } = await import("./api-auth");
    const { mutate } = await import("./config/store");
    const { statusAnnouncementSchema } = await import("./schema");
    const window = { kind: "maintenance", apps: ["plex", "proxmox", "photos"] };
    await mutate((c) => {
      c.settings.statusAnnouncements = [statusAnnouncementSchema.parse({ id: "w", ...window }), statusAnnouncementSchema.parse({ id: "over", ...window, apps: ["proxmox"], endsAt: "soon" })];
    });
    const told = (c: { settings: { statusAnnouncements: { id: string; apps: string[] }[] } } | undefined) => c?.settings.statusAnnouncements.map((a) => [a.id, a.apps]);
    jar.session = admin;
    expect(told((await readPublicConfig()).config)).toEqual([["w", window.apps], ["over", ["proxmox"]]]);
    // One whose end can't be read is over, for them as it is for the admin.
    expect(told((await readPublicConfig(undefined, { visitor: true })).config)).toEqual([["w", ["plex"]]]);
    expect(told((await readConfigAs("jordan"))?.config)).toEqual([["w", ["plex", "photos"]]]);
  });

  it("is nothing for anyone but an admin", async () => {
    jar.session = member;
    expect(await readConfigAs("jordan")).toBeNull();
    jar.session = "";
    expect(await readConfigAs("jordan")).toBeNull();
  });

  it("is nothing for an account that isn't there, or an admin's", async () => {
    jar.session = admin;
    expect(await readConfigAs("nobody")).toBeNull();
    expect(await readConfigAs("kim")).toBeNull();
  });

  // #1206: the layout editor's View as a visitor.
  it("reads the config as someone who isn't signed in, for an admin alone", async () => {
    const { VISITOR_ID } = await import("./what-they-see");
    jar.session = admin;
    const as = await readConfigAs(VISITOR_ID);
    expect(as).toMatchObject({ isAdmin: false, viewer: null });
    expect(as?.config.apps.map((a) => a.id)).toEqual(["plex"]);
    const { visibleBoards } = await import("./nav");
    expect(visibleBoards(as!.config.boards, as!.viewer).map((b) => b.id)).toEqual(["home"]);
    jar.session = member;
    expect(await readConfigAs(VISITOR_ID)).toBeNull();
    jar.session = "";
    expect(await readConfigAs(VISITOR_ID)).toBeNull();
  });
});

// #1404: with permissions the admin hasn't saved.
describe("View as with permissions not saved yet (#1404)", () => {
  const change = { everyone: { take: ["counts" as const], give: ["health" as const] }, groups: { family: { give: ["calendarPage" as const] } } };
  const can = async (place: string) => [...((await readConfigAs(place))?.access.can ?? [])].sort();
  const sessionId = async (token: string) => {
    const { verifySession } = await import("./auth");
    const { readConfigInternal } = await import("./config");
    return (await verifySession(token, (await readConfigInternal()).auth))!.session.id;
  };

  it("reads them for the admin who's making them, and says so", async () => {
    const { holdPreview } = await import("./permissions-preview");
    const { VISITOR_ID, withUnsaved } = await import("./what-they-see");
    jar.session = admin;
    // None held yet: not what's stored, passing for them.
    expect(await readConfigAs(withUnsaved(VISITOR_ID))).toBeNull();
    const before = [await can(VISITOR_ID), await can("jordan")];
    expect(before[0]).toEqual(["calendarPage", "counts", "readingPage"]);
    holdPreview(await sessionId(admin), change);
    expect(await can(withUnsaved(VISITOR_ID))).toEqual(["calendarPage", "health", "readingPage"]);
    expect(await can(withUnsaved("jordan"))).toEqual(before[1]);
    expect((await readConfigAs(withUnsaved("jordan")))!.unsaved).toBe(true);
    // Beside it, what's stored is as it was.
    expect([await can(VISITOR_ID), await can("jordan")]).toEqual(before);
    expect((await readConfigAs("jordan"))!.unsaved).toBe(false);
  });

  it("gives them to nobody else: another admin, a member, a visitor or a wall screen", async () => {
    const { VISITOR_ID, withUnsaved } = await import("./what-they-see");
    const { readPublicConfig } = await import("./api-auth");
    for (const session of [await otherAdminSession("mo"), await adminSession(), member, ""]) {
      jar.session = session;
      expect(await readConfigAs(withUnsaved(VISITOR_ID))).toBeNull();
      expect(await readConfigAs(withUnsaved("jordan"))).toBeNull();
    }
    for (const session of [admin, member, ""]) {
      jar.session = session;
      const wall = await readPublicConfig(undefined, { visitor: true });
      expect([...wall.access.can].sort()).toEqual(["calendarPage", "counts", "readingPage"]);
      expect(wall.unsaved).toBeUndefined();
    }
  });

  it("changes nothing that's stored, nor the config they're read over", async () => {
    const { readConfigInternal } = await import("./config");
    const { withChange } = await import("./permissions-preview");
    const { setsOf } = await import("./permissions");
    const config = await readConfigInternal();
    const was = structuredClone(config);
    const as = withChange(config, { everyone: { give: ["mediaPage"] }, members: { take: ["health"] } });
    expect(setsOf(as).everyone).toContain("mediaPage");
    expect(as.settings.media.who).toBe("everyone");
    expect(config).toEqual(was);
    expect((await readConfigInternal()).auth.permissions).toBeUndefined();
  });

  it("keeps them for half an hour, or until they're saved", async () => {
    const { PREVIEW_MS, endPreview, holdPreview, previewOf } = await import("./permissions-preview");
    holdPreview("one", change, 1000);
    expect(previewOf("one", 999 + PREVIEW_MS)).toEqual(change);
    expect(previewOf("one", 1000 + PREVIEW_MS)).toBeNull();
    expect(previewOf("two", 1000)).toBeNull();
    // Another's comes in: what's run out isn't kept in memory.
    holdPreview("two", {}, 1000 + PREVIEW_MS);
    expect(previewOf("one", 1000)).toBeNull();
    endPreview("two");
    expect(previewOf("two", 1000 + PREVIEW_MS)).toBeNull();
  });

  // An admin made a member with the page open.
  it("ends with their being an admin", async () => {
    const { holdPreview } = await import("./permissions-preview");
    const { VISITOR_ID, withUnsaved } = await import("./what-they-see");
    holdPreview(await sessionId(member), change);
    jar.session = member;
    expect(await readConfigAs(withUnsaved(VISITOR_ID))).toBeNull();
  });
});
