import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { OfflineState } from "./states";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

// A page that can't show its service (#508, #704): what it says of a
// refused key, in the service's own word for it.
describe("OfflineState", () => {
  it("says a service tries again, and names its credential as its field does", () => {
    render(<OfflineState label="Plex" error="Invalid token" settingsHref="/admin/integrations/plex" service="plex" />);
    expect(screen.getByText("This page tries again every few seconds. Plex answered, and turned down the token: check it in its settings.")).toBeTruthy();
  });

  // #651's try-out: after Add it anyway, Home Assistant's page said it
  // tried again every 30 seconds, which it deliberately doesn't.
  it("says Home Assistant won't be sent a refused token again", () => {
    render(<OfflineState label="Home Assistant" error="Invalid token: make a long-lived access token" settingsHref="/admin/integrations/ha" service="homeassistant" />);
    expect(
      screen.getByText(
        "Home Assistant answered, and turned down the token: change it in its settings, and CtrlCenter tries the new one."
      )
    ).toBeTruthy();
  });

  it("says either could be wrong of a service signed in to with both", () => {
    render(<OfflineState error="Sign-in refused — check the username and password" service="adguard" label="AdGuard Home" settingsHref="/x" />);
    expect(screen.getByText(/turned down the username or password: check it in its settings/)).toBeTruthy();
    // FreshRSS's isn't the one people sign in to it with (#1419).
    render(<OfflineState error="Sign-in refused — check the username and API password" service="freshrss" label="FreshRSS" settingsHref="/x" />);
    expect(screen.getByText(/turned down the username or API password: check it in its settings/)).toBeTruthy();
  });

  it("says a key or password where it doesn't know which service", () => {
    render(<OfflineState label="Sonarr" error="Invalid API key" settingsHref="/admin/integrations/sonarr" />);
    expect(screen.getByText(/turned down the key or password: check it in its settings/)).toBeTruthy();
  });
});
