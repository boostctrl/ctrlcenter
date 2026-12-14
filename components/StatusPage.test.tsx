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
  series: { h1: [], d1: d1 == null ? [] : [{ at: "2026-12-14T10", uptime: d1, ms: null }], d30: [], d90: [] },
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
    expect(lastAnswer({ up: true, status: 401, ms: 1 })).toBe("Up · HTTP 401");
    expect(lastAnswer({ up: false, status: 503, ms: 1 })).toBe("Down · HTTP 503");
    expect(lastAnswer({ up: true, status: null, ms: 1 })).toBe("Up");
    expect(lastAnswer({ up: false, status: null, ms: 1, maintenance: true })).toBe("Under maintenance");
    expect(lastAnswer(undefined)).toBe("Checking");
    expect(lastAnswer({ up: false, status: null, ms: 0, untimed: true, pending: true })).toBe("Waiting for its first check");
    // #666: why a check got no answer, inside the line.
    expect(lastAnswer({ up: false, status: null, ms: 1, reason: "Connection refused" })).toBe("Down · Connection refused");
    expect(lastAnswer({ up: false, status: null, ms: 1, reason: "TLS handshake failed" })).toBe("Down · TLS handshake failed");
    // #1071: a keyword or JSON check's miss over the code it expected.
    expect(lastAnswer({ up: false, status: 200, ms: 1, reason: "Keyword not found" })).toBe("Down · Keyword not found");
  });
});

describe("the status page on a phone (#645)", () => {
  it("lists a row an app, by group in the site's order, each with its last answer and uptime, to its own page", async () => {
    render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} groups={["Media", "Tools"]} isAdmin />);
    await screen.findAllByText("Up · HTTP 401");
    const groups = screen.getAllByRole("region").filter((r) => r.closest(".sm\\:hidden"));
    expect(groups.map((g) => g.getAttribute("aria-label"))).toEqual(["Media", "Tools", "Other"]);
    const media = within(groups[0]);
    const rows = media.getAllByRole("link");
    expect(rows.map((r) => r.getAttribute("href"))).toEqual(["/status/plex", "/status/nas"]);
    expect(rows[0].textContent).toBe("PlexUp · HTTP 40199.5%");
    expect(rows[1].textContent).toBe("NASDown · HTTP 50387.3%");
    expect(within(groups[1]).getByRole("link").textContent).toBe("WikiUnder maintenance—");
    expect(within(groups[2]).getByRole("link").textContent).toBe("MiscUp100.0%");
  });
});

describe("the status page for the household (#803)", () => {
  it("says each answer in plain words, on a phone and from sm up", async () => {
    render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} groups={["Media", "Tools"]} />);
    await screen.findAllByText("Working, behind a sign-in");
    const phone = screen.getAllByRole("region").filter((r) => r.closest(".sm\\:hidden"));
    const media = within(phone[0]).getAllByRole("link");
    expect(media[0].textContent).toBe("PlexWorking, behind a sign-in99.5%");
    expect(media[1].textContent).toBe("NASNot working87.3%");
    expect(within(phone[1]).getByRole("link").textContent).toBe("WikiUnder maintenance—");
    expect(within(phone[2]).getByRole("link").textContent).toBe("MiscWorking100.0%");
    // From sm up, a working row says so too, and none shows a code.
    const cards = screen.getAllByRole("region").filter((r) => r.closest(".max-sm\\:hidden"));
    expect(within(cards[0]).getAllByText("Working, behind a sign-in").length).toBeGreaterThan(0);
    expect(within(cards[0]).getAllByText("Not working").length).toBeGreaterThan(0);
    expect(screen.queryByText(/401|503/)).toBeNull();
  });

  it("keeps the code for an admin from sm up", async () => {
    render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} groups={["Media", "Tools"]} isAdmin />);
    const cards = (await screen.findAllByRole("region")).filter((r) => r.closest(".max-sm\\:hidden"));
    expect((await within(cards[0]).findAllByText("Down · HTTP 503")).length).toBeGreaterThan(0);
    expect(within(cards[0]).queryByText("Working, behind a sign-in")).toBeNull();
    // #917: an up row says what its check got too, as on a phone, where it
    // said nothing.
    expect(within(cards[0]).getAllByText("Up · HTTP 401").length).toBeGreaterThan(0);
  });

  // #917: the state goes under the address, where it has the row's room,
  // and the figures keep a fixed place for the latency so the %s line up.
  it("says the state under the address, and keeps the latency to a fixed width", async () => {
    render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} groups={["Media", "Tools"]} isAdmin />);
    const cards = (await screen.findAllByRole("region")).filter((r) => r.closest(".max-sm\\:hidden"));
    const [down] = await within(cards[0]).findAllByText("Down · HTTP 503");
    expect(down.previousElementSibling?.textContent).toBe("nas.test");
    // No latency in the range: its place is kept from lg up all the same.
    const figures = within(cards[0]).getAllByText("87.3%")[0].parentElement!;
    expect(figures.lastElementChild?.className).toContain("lg:w-[5.75rem]");
  });
});

// #873, #917: a push app waiting for its first ping, which /api/status
// answers nothing for, reads as every other page says it.
describe("the status page for an app with no reading yet", () => {
  it("says it's waiting for its first check, on a phone and from sm up, once the statuses have come", async () => {
    const apps = [...APPS, app("job", "Backups", "Other")];
    render(<StatusPage apps={apps} defaultRange="d1" announcements={[]} groups={["Media", "Tools"]} isAdmin />);
    const phone = await screen.findAllByRole("region");
    await within(phone.filter((r) => r.closest(".sm\\:hidden"))[2]).findByText("Waiting for its first check");
    const cards = screen.getAllByRole("region").filter((r) => r.closest(".max-sm\\:hidden"));
    expect(within(cards[2]).getAllByText("Waiting for its first check").length).toBeGreaterThan(0);
    // Only the app without one.
    for (const card of cards.slice(0, 2)) expect(within(card).queryByText("Waiting for its first check")).toBeNull();
  });
});

// #917: each row was two Tab stops, its link and its strip.
describe("the status page's rows from sm up", () => {
  it("are one Tab stop each, the strip still described", async () => {
    render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} groups={["Media", "Tools"]} />);
    const cards = (await screen.findAllByRole("region")).filter((r) => r.closest(".max-sm\\:hidden"));
    const strips = await within(cards[0]).findAllByRole("img", { name: /24h uptime timeline/ });
    expect(strips.length).toBeGreaterThan(0);
    for (const strip of strips) expect(strip.hasAttribute("tabindex")).toBe(false);
  });
});
