import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { AppMonitoring } from "./AppPanes";
import { BLANK_APP } from "./appDraft";

vi.mock("@/components/PrefsProvider", async (original) => ({
  ...(await original<typeof import("@/components/PrefsProvider")>()),
  useLocalePrefs: () => ({ timezone: "UTC" }),
}));

const mount = (status: { up: boolean; status: number | null; ms: number }, expectStatus = "") =>
  render(
    <AppMonitoring
      d={{ ...BLANK_APP, name: "Sonarr", url: "https://sonarr.lan", monitor: true, checkType: "http", expectStatus, upMode: expectStatus ? "ok" : "any" }}
      set={() => {}}
      id={null}
      status={status}
      pushToken=""
      checksOn
      defaultInterval={5}
      advancedOpen={false}
      onAdvancedOpen={() => {}}
    />
  );

// #667: the "Any response" hint says when the last check passed on a proxy's
// error, and what to choose instead.
describe("the app editor's check, on a proxy's error", () => {
  it("says the last check passed on the proxy's 502", () => {
    mount({ up: true, status: 502, ms: 9 });
    expect(screen.getByText(/Its last check got HTTP 502 from a proxy.*Choose 2xx & 3xx to count this as down\./)).toBeTruthy();
  });

  it("keeps the usual hint otherwise", () => {
    mount({ up: true, status: 200, ms: 9 });
    expect(screen.getByText(/Any reachable host counts as up/)).toBeTruthy();
  });
});

// #666: a name CtrlCenter's server can't resolve points to the README.
describe("the app editor's check, on a name not found", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => Response.json({}))));
  afterEach(() => vi.unstubAllGlobals());
  const down = { up: false, status: null, ms: 5000, reason: "Name not found" };
  const draft = (checkType: "http" | "dns") => ({ ...BLANK_APP, name: "Plex", url: "https://plex.lan", monitor: true, checkType, upMode: "ok" as const });
  const open = (checkType: "http" | "dns", status = down) =>
    render(
      <AppMonitoring
        d={draft(checkType)}
        set={() => {}}
        id="plex"
        status={status}
        pushToken=""
        checksOn
        defaultInterval={5}
        advancedOpen={false}
        onAdvancedOpen={() => {}}
      />
    );

  it("says why, and links to split-horizon DNS", () => {
    open("http");
    expect(screen.getByText(/Name not found/)).toBeTruthy();
    const link = screen.getByRole("link", { name: "Status checks and split-horizon DNS" });
    expect(link.getAttribute("href")).toBe("https://github.com/boostctrl/ctrlcenter#status-checks-and-split-horizon-dns");
  });

  it("leaves it out for a DNS check, about the server it tests", () => {
    open("dns");
    expect(screen.queryByRole("link", { name: "Status checks and split-horizon DNS" })).toBeNull();
  });

  it("leaves it out for a refused connection", () => {
    open("http", { ...down, reason: "Connection refused" });
    expect(screen.queryByRole("link", { name: "Status checks and split-horizon DNS" })).toBeNull();
  });
});
