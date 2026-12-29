import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { configSchema } from "@/lib/schema";
import type { PublicConfig } from "@/lib/api-auth";
import { ViewAsAccount } from "@/components/SiteHref";

vi.mock("@/components/StatusDetail", () => ({ default: () => null }));
const { default: StatusDetailPage } = await import("./StatusDetailPage");

const config = configSchema.parse({
  apps: [{ id: "nas", name: "NAS", url: "https://nas.lan" }],
  settings: { statusChecks: true },
});
const pub = { config, isAdmin: false, viewer: null } as unknown as PublicConfig;

// #917: an app's own status page had no way back to the list.
describe("an app's status page", () => {
  it("leads back to the status list", async () => {
    render(await StatusDetailPage({ pub, app: config.apps[0], bar: null }));
    expect(screen.getByRole("link", { name: "Status" }).getAttribute("href")).toBe("/status");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("NAS");
  });

  it("keeps the way back under View as", async () => {
    render(<ViewAsAccount account="sam">{await StatusDetailPage({ pub, app: config.apps[0], bar: null })}</ViewAsAccount>);
    expect(screen.getByRole("link", { name: "Status" }).getAttribute("href")).toMatch(/^\/admin\/view-as\/sam\/status/);
  });
});
