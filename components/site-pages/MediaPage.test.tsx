import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import MediaPage from "./MediaPage";
import type { MediaPage as MediaRows, MediaRow } from "@/lib/media";

// The Media page with nothing feeding it, as an admin finds it (#840's
// review): with integrations chosen but each switched off, "Choose one in
// Admin → General" sent them where every one was chosen already.
afterEach(cleanup);
// A page with something on it redraws itself (MediaRefresh).
vi.mock("next/navigation", async (original) => ({ ...(await original<typeof import("next/navigation")>()), useRouter: () => ({ refresh: vi.fn() }) }));

const unfed: MediaRow = { cards: [], more: 0, fed: false, unread: false, notes: [] };
const rows: MediaRows = { recent: unfed, episodes: unfed, movies: unfed, at: 0 };

describe("a row nothing feeds", () => {
  // #840's second try-out: with the only Sonarr switched off, the TV row
  // was gone without a word, the admin's page too.
  it("is on an admin's page, saying why, while something else feeds the page", () => {
    const fed: MediaRow = { ...unfed, fed: true, cards: [{ key: "k", kind: "movie", name: "Conclave", year: 2024, detail: "", at: 1, poster: null, on: ["Plex"] }] };
    const idle: MediaRow = { ...unfed, trouble: [{ name: "Sonarr 4K", line: "Switched off, so it feeds nothing here", href: "/admin/integrations?edit=sonarr-4k" }] };
    render(<MediaPage rows={{ recent: fed, episodes: idle, movies: unfed, at: 0 }} isAdmin chosen bar={null} />);
    const tv = screen.getByRole("region", { name: "This week on TV" }).textContent!;
    expect(tv).toContain("Nothing feeds this row.");
    expect(tv).toContain("Sonarr 4K: Switched off, so it feeds nothing here.");
    expect(screen.queryByRole("region", { name: "Coming soon" })).toBeNull();
  });
});

describe("an admin's page with nothing feeding it", () => {
  it("says to choose one on General when none is chosen", () => {
    render(<MediaPage rows={rows} isAdmin chosen={false} bar={null} />);
    expect(screen.getByText(/Choose a Plex, Jellyfin, Sonarr or Radarr for it/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Choose in General" }).getAttribute("href")).toBe("/admin/general#settings-card-media-page");
  });
  it("sends them to Integrations when the chosen ones are switched off or not set up", () => {
    render(<MediaPage rows={rows} isAdmin chosen bar={null} />);
    expect(screen.getByText(/The integrations chosen for it are switched off or not set up/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Integrations" }).getAttribute("href")).toBe("/admin/integrations");
    expect(screen.queryByText(/Choose a Plex/)).toBeNull();
  });
});
