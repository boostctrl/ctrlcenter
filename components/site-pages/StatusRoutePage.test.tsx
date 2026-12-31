import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { configSchema } from "@/lib/schema";
import type { PublicConfig } from "@/lib/api-auth";

vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "home.lan" }) }));
vi.mock("@/lib/check-address", () => ({ checkAddresses: async () => () => undefined }));
vi.mock("@/components/PrefsProvider", () => ({
  useLocalePrefs: () => ({ timezone: "UTC" }),
  useViewerZone: () => ({ timezone: "UTC", zoneTag: "", timeFormat: "12h" }),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));
vi.stubGlobal("fetch", vi.fn(async () => Response.json({ checkedAt: Date.now(), results: [], apps: [] })));
const { default: StatusRoutePage } = await import("./StatusRoutePage");

const show = async (apps: object[], isAdmin: boolean) => {
  const config = configSchema.parse({ apps, settings: { statusChecks: true } });
  render(await StatusRoutePage({ pub: { config, isAdmin, viewer: null } as unknown as PublicConfig, bar: null }));
};

// An admin was told there were no apps, "Checked just now", with a Refresh
// and no way to add one (#1427).
describe("the status page with nothing to list", () => {
  it("takes an admin to add the first app", async () => {
    await show([], true);
    screen.getByText("No apps to show here");
    expect(screen.getByRole("link", { name: "Add an app" }).getAttribute("href")).toBe("/admin/apps?add=1");
    expect(screen.queryByRole("button", { name: /Refresh/ })).toBeNull();
    expect(screen.queryByText(/Checked/)).toBeNull();
  });

  it("takes an admin whose apps have no check to Monitors", async () => {
    await show([{ id: "nas", name: "NAS", url: "https://nas.lan", monitor: false }], true);
    expect(screen.getByRole("link", { name: "Open Monitors" }).getAttribute("href")).toBe("/admin/checks");
  });

  it("offers a visitor nothing they can't do", async () => {
    await show([], false);
    screen.getByText("No apps to show here");
    expect(screen.queryByRole("link", { name: /Add an app|Monitors/ })).toBeNull();
  });
});

// A lone "Other" stood over every app when none had a group.
describe("the groups on the status page", () => {
  const app = (id: string, group = "") => ({ id, name: id.toUpperCase(), url: `https://${id}.lan`, group });
  const headings = () => screen.queryAllByRole("heading", { level: 2 }).map((h) => h.textContent);

  it("head nothing where no app is in one", async () => {
    await show([app("nas"), app("wiki")], false);
    screen.getAllByText("NAS");
    expect(headings()).not.toContain("Other");
    expect(document.querySelector('section[aria-label=""]')).toBeNull();
  });

  it("keep Other for the apps in none beside those in one", async () => {
    await show([app("nas"), app("plex", "media")], false);
    expect(headings()).toContain("Other");
  });
});
