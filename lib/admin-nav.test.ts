import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { ADMIN_HOME, ADMIN_NAV, ADMIN_OVERVIEW, ADMIN_PAGES, adminPage, adminPageAt, integrationPath, legacyAdminPath } from "./admin-nav";

// The pages under the sidebar's groups; the Overview stands above them, at
// /admin itself (#591).
const pages = ADMIN_NAV.flatMap((g) => g.pages);
const ROOT = path.join(__dirname, "..");

describe("the admin's pages (#584)", () => {
  it("gives every page its own address under /admin, and a route that serves it", () => {
    expect(new Set(pages.map((p) => p.id)).size).toBe(pages.length);
    expect(new Set(pages.map((p) => p.href)).size).toBe(pages.length);
    for (const p of pages) {
      expect(p.href).toBe(`/admin/${p.id}`);
      expect(fs.existsSync(path.join(ROOT, "app", "admin", "(portal)", p.id, "page.tsx")), p.href).toBe(true);
    }
    expect(ADMIN_PAGES).toEqual([ADMIN_OVERVIEW, ...pages]);
  });

  it("opens on the Overview, at /admin itself (#591)", () => {
    expect(ADMIN_OVERVIEW).toMatchObject({ id: "overview", href: "/admin" });
    expect(ADMIN_HOME).toBe("/admin");
    expect(fs.existsSync(path.join(ROOT, "app", "admin", "(portal)", "page.tsx"))).toBe(true);
    // The redirect-only page it replaced is gone: two pages can't share an address.
    expect(fs.existsSync(path.join(ROOT, "app", "admin", "page.tsx"))).toBe(false);
    expect(adminPage("overview").label).toBe("Overview");
  });

  it("serves no admin page the sidebar doesn't list", () => {
    const dir = path.join(ROOT, "app", "admin", "(portal)");
    const routes = fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
    expect(routes.sort()).toEqual(pages.map((p) => p.id).sort());
  });

  it("is rendered and audited page for page by the smoke test", () => {
    const smoke = fs.readFileSync(path.join(ROOT, "scripts", "smoke.mjs"), "utf8");
    const list = /const ADMIN_PAGES = \[([^\]]+)\]/.exec(smoke)?.[1] ?? "";
    expect([...list.matchAll(/"([^"]+)"/g)].map((m) => m[1])).toEqual(pages.map((p) => p.id));
    expect(smoke).toContain(`const ADMIN_HOME = "${ADMIN_HOME}";`);
  });

  it("finds the page an address belongs to, one beneath it included", () => {
    expect(adminPageAt("/admin/apps")?.id).toBe("apps");
    expect(adminPageAt("/admin/integrations/sonarr-4k")?.id).toBe("integrations");
    // A page whose address merely starts the same is another page.
    expect(adminPageAt("/admin/sign-in")?.id).toBe("sign-in");
    expect(adminPageAt("/admin/appsmith")).toBeNull();
    // Every page is beneath the Overview's address; only /admin itself is it.
    expect(adminPageAt("/admin")?.id).toBe("overview");
    expect(adminPageAt("/admin/setup")).toBeNull();
    expect(adminPage("look").label).toBe("Site look");
  });

  it("keeps /admin itself, with nothing of the old portal in its address, on the Overview", () => {
    expect(ADMIN_PAGES.some((p) => p.href === ADMIN_HOME)).toBe(true);
    expect(legacyAdminPath()).toBe(ADMIN_HOME);
  });

  it("sends every address of the tabbed portal to the page that took its place", () => {
    expect(legacyAdminPath("apps")).toBe("/admin/apps");
    expect(legacyAdminPath("bookmarks")).toBe("/admin/bookmarks");
    expect(legacyAdminPath("themes")).toBe("/admin/themes");
    expect(legacyAdminPath("settings")).toBe("/admin/general");
    expect(legacyAdminPath("settings", "general")).toBe("/admin/general");
    expect(legacyAdminPath("settings", "layout")).toBe("/admin/boards");
    expect(legacyAdminPath("settings", "widgets")).toBe("/admin/boards");
    expect(legacyAdminPath("settings", "monitoring")).toBe("/admin/checks");
    expect(legacyAdminPath("settings", "integrations")).toBe("/admin/integrations");
    expect(legacyAdminPath("settings", "announcements")).toBe("/admin/announcements");
    expect(legacyAdminPath("settings", "security")).toBe("/admin/security");
    expect(legacyAdminPath("settings", "users")).toBe("/admin/people");
    // Every target is a page in the sidebar.
    for (const section of ["general", "layout", "widgets", "monitoring", "integrations", "announcements", "security", "users"])
      expect(adminPageAt(legacyAdminPath("settings", section))).not.toBeNull();
  });

  it("falls back to a real page for an address it doesn't know", () => {
    expect(legacyAdminPath("nonsense")).toBe(ADMIN_HOME);
    expect(legacyAdminPath("settings", "nonsense")).toBe("/admin/general");
    // A section without the Settings tab was never an address.
    expect(legacyAdminPath(undefined, "widgets")).toBe(ADMIN_HOME);
  });

  it("escapes an integration's id in its address", () => {
    expect(integrationPath("sonarr-4k")).toBe("/admin/integrations/sonarr-4k");
    expect(integrationPath("a/b")).toBe("/admin/integrations/a%2Fb");
  });
});
