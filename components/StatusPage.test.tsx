import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";

// The status page on a phone (#645): a row an app, by group.
vi.mock("./PrefsProvider", () => ({ useLocalePrefs: () => ({ timezone: "UTC" }), useLookPrefs: () => ({ surfaceIsLight: false }) }));
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  }
);
const { default: StatusPage, lastAnswer } = await import("./StatusPage");

const app = (id: string, name: string, group: string) => ({ id, name, icon: "", subtitle: "", url: `https://${id}.test`, group });
const APPS = [app("wiki", "Wiki", "Tools"), app("plex", "Plex", "Media"), app("nas", "NAS", "Media"), app("misc", "Misc", "Other")];
const windows = (v: number | null) => ({ h1: v, d1: v, d30: v, d90: v });
const history = (id: string, d1: number | null) => ({
  id,
  uptime: { ...windows(null), d1 },
  latency: windows(null),
  series: { h1: [], d1: [], d30: [], d90: [] },
  since: null,
  downSince: null,
});

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.startsWith("/api/status/history")) {
        return Response.json({ apps: [history("plex", 99.5), history("nas", 87.25), history("wiki", null), history("misc", 100)] });
      }
      return Response.json({
        checkedAt: Date.now(),
        results: [
          { id: "plex", up: true, status: 401, ms: 20 },
          { id: "nas", up: false, status: 503, ms: 30 },
          { id: "wiki", up: false, status: null, ms: 0, maintenance: true },
          { id: "misc", up: true, status: null, ms: 5 },
        ],
      });
    })
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("lastAnswer", () => {
  it("says the state and the HTTP answer, or what there is", () => {
    expect(lastAnswer({ up: true, status: 401, ms: 1 })).toBe("up · 401");
    expect(lastAnswer({ up: false, status: 503, ms: 1 })).toBe("down · 503");
    expect(lastAnswer({ up: true, status: null, ms: 1 })).toBe("up");
    expect(lastAnswer({ up: false, status: null, ms: 1, maintenance: true })).toBe("maintenance");
    expect(lastAnswer(undefined)).toBe("checking");
    // #666: why a check got no answer, inside the line.
    expect(lastAnswer({ up: false, status: null, ms: 1, reason: "Connection refused" })).toBe("down · connection refused");
    expect(lastAnswer({ up: false, status: null, ms: 1, reason: "TLS handshake failed" })).toBe("down · TLS handshake failed");
  });
});

describe("the status page on a phone (#645)", () => {
  it("lists a row an app, by group in the site's order, each with its last answer and uptime, to its own page", async () => {
    render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} groups={["Media", "Tools"]} />);
    await screen.findByText("up · 401");
    const groups = screen.getAllByRole("region").filter((r) => r.closest(".sm\\:hidden"));
    expect(groups.map((g) => g.getAttribute("aria-label"))).toEqual(["Media", "Tools", "Other"]);
    const media = within(groups[0]);
    const rows = media.getAllByRole("link");
    expect(rows.map((r) => r.getAttribute("href"))).toEqual(["/status/plex", "/status/nas"]);
    expect(rows[0].textContent).toBe("Plexup · 40199.5%");
    expect(rows[1].textContent).toBe("NASdown · 50387.3%");
    expect(within(groups[1]).getByRole("link").textContent).toBe("Wikimaintenance—");
    expect(within(groups[2]).getByRole("link").textContent).toBe("Miscup100.0%");
  });
});
