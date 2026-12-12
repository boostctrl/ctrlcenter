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
  const { appItemSchema, boardSchema } = await import("./schema");
  admin = await adminSession();
  member = await memberSession("jordan", ["family"]);
  await otherAdminSession("kim");
  await mutate((c) => {
    c.boards = [
      boardSchema.parse({ id: "home", name: "Home", visibility: "public", layout: { sections: [] } }),
      boardSchema.parse({ id: "infra", name: "Infrastructure", visibility: "private", layout: { sections: [] } }),
      boardSchema.parse({ id: "family", name: "Family", visibility: "private", audience: { groups: ["family"] }, layout: { sections: [] } }),
    ];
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
});
