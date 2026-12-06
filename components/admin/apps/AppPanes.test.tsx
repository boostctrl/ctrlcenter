import { describe, it, expect, vi } from "vitest";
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
