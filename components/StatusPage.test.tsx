import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { statusAnnouncementSchema } from "@/lib/schema";
import { upToDateWords, type StatusResponse } from "@/lib/status";

// The status page on a phone (#645): a row an app, by group.
vi.mock("./PrefsProvider", () => ({ useLocalePrefs: () => ({ timezone: "UTC" }), useViewerZone: () => ({ timezone: "UTC", zoneTag: "", timeFormat: "12h" }), useLookPrefs: () => ({ surfaceIsLight: false }) }));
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
const windows = (v: number | null) => ({ h1: v, d1: v, d7: v, d30: v, d90: v });
const history = (id: string, d1: number | null) => ({
  id,
  uptime: { ...windows(null), d1 },
  latency: windows(null),
  series: { h1: [], d1: d1 == null ? [] : [{ at: "2026-12-14T10", uptime: d1, ms: null }], d7: [], d30: [], d90: [] },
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

// #1256: an app's page opened on the site's range, whatever this one was on.
it("opens an app's page over the range picked", async () => {
  render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} groups={["Media", "Tools"]} />);
  const links = () => screen.getAllByRole("link", { name: /Plex/ }).map((a) => a.getAttribute("href"));
  expect(links()).toEqual(["/status/plex", "/status/plex"]);
  fireEvent.click(within(screen.getByRole("group", { name: "Uptime range" })).getByRole("button", { name: "7d" }));
  expect(links()).toEqual(["/status/plex?range=d7", "/status/plex?range=d7"]);
  expect(window.location.search).toBe("?range=d7");
  window.history.replaceState(null, "", "/");
});

describe("the status page on a phone (#645)", () => {
  // #1222: "0.0%" over 90 days for an app first checked minutes ago.
  it("says since when a figure counts, when it's not the whole range, as from sm up", async () => {
    const answer = vi.mocked(fetch).getMockImplementation()!;
    const since = Date.now() - 2 * 86_400_000;
    vi.mocked(fetch).mockImplementation(async (url) =>
      String(url).startsWith("/api/status/history")
        ? Response.json({ apps: [{ ...history("plex", 99.5), uptime: windows(99.5), since }, { ...history("nas", 87.25), uptime: windows(87.25), since: Date.now() - 200 * 86_400_000 }] })
        : answer(url)
    );
    render(<StatusPage apps={APPS} defaultRange="d90" announcements={[]} groups={["Media", "Tools"]} />);
    const said = await screen.findAllByText(/^since [A-Z][a-z]{2} \d+$/);
    expect(said.map((e) => e.closest(".sm\\:hidden, .max-sm\\:hidden")!.className.includes("max-sm:hidden"))).toEqual([false, true]);
    expect(said[0].closest("a")?.getAttribute("href")).toBe("/status/plex");
  });

  // The board said it needed a look, and this page that it was fine.
  it("says what's wrong inside an app that answers, here and from sm up", async () => {
    render(<StatusPage apps={APPS.map((a) => ({ ...a, inside: "1 download stuck" }))} defaultRange="d1" announcements={[]} groups={["Media", "Tools"]} />);
    const said = await screen.findAllByText("1 download stuck");
    // Not of one that's down, or in maintenance: there that's what to know.
    const names = said.map((e) => e.closest("li, .glass-card")!.textContent);
    expect(names).toHaveLength(4);
    for (const name of ["Plex", "Misc"]) expect(names.filter((n) => n?.includes(name))).toHaveLength(2);
  });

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
    // A long name wraps rather than being cut (#1343), here and from sm up.
    const names = screen.getAllByText("Plex");
    expect(names).toHaveLength(2);
    for (const name of names) expect(name.className).toMatch(/^(?!.*truncate).*\[overflow-wrap:anywhere\]/);
  });
});

// #833: the Status page's own choice, in the forms that suit a row.
describe("the status page's style", () => {
  const states = () => [...document.querySelectorAll("[class*='state-is-']")].map((e) => /state-is-(\w+)/.exec(e.className)![1]);

  it("is a dot, a pill or a bar, on a phone and from sm up, with the answer in words beside any", async () => {
    for (const style of ["dot", "pill", "bar"] as const) {
      const { unmount } = render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} groups={["Media", "Tools"]} style={style} />);
      await screen.findAllByText(style === "pill" ? "Down" : "Not working");
      // The phone's rows, then the cards: Plex, NAS, Wiki and Misc in each.
      const each = ["up", "down", "maintenance", "up"];
      expect(states(), style).toEqual(style === "dot" ? [] : [...each, ...each]);
      // The pill has the word, so under the name there's only what's past it,
      // with the word again for a screen reader, which the pill is hidden from.
      expect(screen.queryAllByText("Down", { selector: ".state-word" }), style).toHaveLength(style === "pill" ? 2 : 0);
      expect(screen.queryAllByText("Down", { selector: ".sr-only" }), style).toHaveLength(style === "pill" ? 2 : 0);
      expect(screen.queryAllByText(/^(Not working|Working|Under maintenance)$/), style).toHaveLength(style === "pill" ? 0 : 6);
      unmount();
    }
  });
});

// #833: amber with "Working" under it said nothing of what was wrong.
describe("an app that's up with something to fix", () => {
  it("says what on a phone's row, to an admin and to the household", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(
          url.startsWith("/api/status/history")
            ? { apps: [] }
            : { checkedAt: Date.now(), results: [{ id: "plex", up: true, status: 200, ms: 20, warning: "Certificate expires in 5 days" }] }
        )
      )
    );
    for (const isAdmin of [true, false]) {
      const { unmount } = render(<StatusPage apps={[APPS[1]]} defaultRange="d1" announcements={[]} isAdmin={isAdmin} />);
      await screen.findAllByText(/Certificate expires in 5 days/);
      const row = screen.getAllByRole("link").find((l) => l.closest(".sm\\:hidden") && l.getAttribute("href") === "/status/plex")!;
      expect(row.textContent).toBe("PlexUp, Certificate expires in 5 days—");
      unmount();
    }
  });
});

// #1101: signed out of a site whose apps are all for members, it said
// "Checking services…" for good.
describe("the status page with no app to show", () => {
  it("says so, or the incident in force", () => {
    const { unmount } = render(<StatusPage apps={[]} defaultRange="d1" announcements={[]} />);
    screen.getByText("No apps to show here");
    expect(screen.queryByText("Checking services…")).toBeNull();
    // Nothing was checked, so nothing says when, nor offers to (#1427).
    expect(screen.queryByRole("button", { name: /Refresh/ })).toBeNull();
    unmount();
    const incident = statusAnnouncementSchema.parse({ id: "wifi", kind: "incident", title: "The Wi-Fi is down", body: "" });
    render(<StatusPage apps={[]} defaultRange="d1" announcements={[incident]} />);
    expect(screen.getAllByText("The Wi-Fi is down").length).toBeGreaterThan(1);
    screen.getByText("No apps to show here");
  });
});

// #916: it said "All systems operational" with a drive failing.
describe("the status page with something wrong with an integration", () => {
  it("speaks of the apps alone and says what else is wrong, to an admin", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.startsWith("/api/status/history")
          ? Response.json({ apps: [] })
          : Response.json({ checkedAt: Date.now(), results: APPS.map((a) => ({ id: a.id, up: true, status: 200, ms: 5 })), integrations: { count: 1, name: "Scrutiny", how: "broken" } })
      )
    );
    const { unmount } = render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} isAdmin />);
    expect((await screen.findByRole("link", { name: "Scrutiny needs fixing" })).getAttribute("href")).toBe("/admin/integrations?show=problems");
    screen.getByText("All 4 apps are up");
    unmount();
    render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} />);
    await screen.findByText("All systems operational");
    expect(screen.queryByText(/Scrutiny/)).toBeNull();
  });
});

// #1332: with no answer from the start it went on saying "Checking services…".
describe("the status page when nothing answers", () => {
  it("says it can't check, whether refused or unreachable", async () => {
    for (const answer of [async () => new Response("", { status: 500 }), async () => Promise.reject(new TypeError("fetch failed"))]) {
      vi.stubGlobal("fetch", vi.fn(answer));
      const { unmount } = render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} />);
      await screen.findByText("Can’t check the apps right now");
      expect(screen.queryByText("Checking services…")).toBeNull();
      unmount();
    }
  });

  it("says so when an answer never comes, and shows the apps without their history when only that doesn't", async () => {
    const never = (_url: string, init: RequestInit) => new Promise<Response>((_, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))));
    const answered = vi.mocked(fetch).getMockImplementation()!;
    vi.useFakeTimers();
    try {
      for (const [late, said] of [["/api/status", "Can’t check the apps right now"], ["/api/status/history", "NAS is down"]] as const) {
        vi.stubGlobal("fetch", vi.fn((url: string, init: RequestInit) => (url.startsWith(late) ? never(url, init) : answered(url, init))));
        const { unmount } = render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} />);
        await act(async () => void (await vi.advanceTimersByTimeAsync(20_000)));
        screen.getByText(said);
        unmount();
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("draws down and maintenance as rings, as a board does", async () => {
    const { container } = render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} />);
    await screen.findAllByText("Not working");
    expect(container.querySelectorAll(".rounded-full.border-status-down").length).toBeGreaterThan(1);
    expect(container.querySelectorAll(".rounded-full.border-status-info").length).toBeGreaterThan(1);
    expect(container.querySelector(".rounded-full.bg-status-down")).toBeNull();
  });
});

describe("the status page for the household (#803)", () => {
  it("says each answer in plain words, on a phone and from sm up", async () => {
    render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} groups={["Media", "Tools"]} />);
    await screen.findAllByText("Working, at its own sign-in page");
    const phone = screen.getAllByRole("region").filter((r) => r.closest(".sm\\:hidden"));
    const media = within(phone[0]).getAllByRole("link");
    expect(media[0].textContent).toBe("PlexWorking, at its own sign-in page99.5%");
    expect(media[1].textContent).toBe("NASNot working87.3%");
    expect(within(phone[1]).getByRole("link").textContent).toBe("WikiUnder maintenance—");
    expect(within(phone[2]).getByRole("link").textContent).toBe("MiscWorking100.0%");
    // From sm up, a working row says so too, and none shows a code.
    const cards = screen.getAllByRole("region").filter((r) => r.closest(".max-sm\\:hidden"));
    expect(within(cards[0]).getAllByText("Working, at its own sign-in page").length).toBeGreaterThan(0);
    expect(within(cards[0]).getAllByText("Not working").length).toBeGreaterThan(0);
    expect(screen.queryByText(/401|503/)).toBeNull();
  });

  it("keeps the code for an admin from sm up", async () => {
    render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} groups={["Media", "Tools"]} isAdmin />);
    const cards = (await screen.findAllByRole("region")).filter((r) => r.closest(".max-sm\\:hidden"));
    expect((await within(cards[0]).findAllByText("Down · HTTP 503")).length).toBeGreaterThan(0);
    expect(within(cards[0]).queryByText("Working, at its own sign-in page")).toBeNull();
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
    // Sized by the text (em) and a least width, so a theme's large text
    // and a wide font for numbers don't run past it (#824: at 5.75rem
    // "avg 208 ms" did).
    expect(figures.lastElementChild?.className).toContain("lg:min-w-[6.5em]");
    expect(figures.lastElementChild?.className).toMatch(/\btext-xs\b/);
    expect(figures.lastElementChild?.className).not.toMatch(/lg:w-\[/);
    // Their column grows with them: at a fixed 10rem, large text pushed
    // the % out of its left edge, into the uptime bars.
    const column = figures.parentElement!;
    expect(column.className).toContain("lg:min-w-[calc(10rem*var(--text-size))]");
    expect(column.className).toMatch(/\blg:w-auto\b/);
    expect(column.className).not.toMatch(/\blg:w-40\b/);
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

// #819: the summary said what was down, and since when only a tap deeper.
describe("the status page's summary", () => {
  // #1395: Refresh reads the results again and starts no check, so it often
  // changed nothing, and was taken for broken.
  it("says what Refresh found: nothing newer and when to expect it, newer checks, or no answer", async () => {
    const answer = vi.mocked(fetch).getMockImplementation()!;
    const at = Date.now() - 4 * 60_000;
    let times: Partial<StatusResponse> | null = { checkedAt: at, nextCheckAt: at + 5 * 60_000 };
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url).startsWith("/api/status/history")) return answer(url, init);
      return times ? Response.json({ ...(await (await answer(url, init)).json()), ...times }) : new Response("", { status: 502 });
    });
    render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} />);
    await screen.findByText("Checked 4m ago");
    // The page's own reads say nothing.
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("");
    const press = async () => {
      await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Refresh" }).disabled).toBe(false));
      fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
      expect(status.textContent).toBe("");
      await waitFor(() => expect(status.textContent).not.toBe(""));
      return status.textContent;
    };
    expect(await press()).toBe("Up to date. The next check is in about 1 minute.");
    times = { checkedAt: at, nextCheckAt: at + 10 * 60_000 };
    expect(await press()).toBe("Updated with the latest checks.");
    // A push check is read as it stands each time: that's no newer check. One
    // that's overdue since is, whenever the others are.
    times = { checkedAt: at + 60_000, nextCheckAt: at + 10 * 60_000 };
    expect(await press()).toMatch(/^Up to date\./);
    times = { ...times, results: [{ id: APPS[0].id, up: false, status: null, ms: 0 }] };
    expect(await press()).toBe("Updated with the latest checks.");
    times = null;
    expect(await press()).toBe("The latest checks didn’t load. Try again in a moment.");
  });

  // #1403: an outage under a minute old was on a page "Checked 3m ago", the
  // time of an app checked less often.
  it("says when anything was last checked, not the oldest of them", async () => {
    const answer = vi.mocked(fetch).getMockImplementation()!;
    const now = Date.now();
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url).startsWith("/api/status/history")) return answer(url, init);
      const result = (id: string, ago: number) => ({ id, up: true, status: 200, ms: 5, checkedAt: now - ago });
      return Response.json({ checkedAt: now - 40 * 60_000, results: [result(APPS[0].id, 40 * 60_000), result("other", 2 * 60_000)] });
    });
    render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} />);
    await screen.findByText("Checked 2m ago");
  });

  it("puts the next check in words", () => {
    const now = 1_796_688_000_000;
    expect(upToDateWords(now + 4.6 * 60_000, now)).toBe("Up to date. The next check is in about 5 minutes.");
    expect(upToDateWords(now + 20_000, now)).toBe("Up to date. The next check is in less than a minute.");
    // Due, and the round isn't in yet.
    expect(upToDateWords(now - 20_000, now)).toBe("Up to date. The next check is in less than a minute.");
    expect(upToDateWords(undefined, now)).toBe("Up to date.");
  });

  it("says since when what's down has been", async () => {
    const went = Date.now() - (2 * 60 + 3) * 60_000;
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url) => {
      const res = await answer(url as string);
      if (String(url).startsWith("/api/status/history")) return res;
      const body = await res.json();
      body.results[1].downSince = went;
      return Response.json(body);
    });
    render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} />);
    expect((await screen.findByText(/^Since/)).textContent).toMatch(/^Since .+, for\u00a02h\u00a03m · Checked/);
  });

  // The review of #819: "The first down since" was chosen by counting every
  // app down, its time taken from those the poller had marked, so with one
  // marked of two down it gave that one's time to both. With several down,
  // the one down longest is named.
  it("names the one down longest when several are down", async () => {
    const longest = Date.now() - (5 * 60 + 1) * 60_000;
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url) => {
      const res = await answer(url as string);
      if (String(url).startsWith("/api/status/history")) return res;
      const body = await res.json();
      // NAS down for 5h 1m, Misc down too, and not marked.
      body.results[1].downSince = longest;
      body.results[3] = { id: "misc", up: false, status: 502, ms: 5 };
      return Response.json(body);
    });
    render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} />);
    expect(await screen.findByText("NAS and Misc are down")).toBeTruthy();
    expect((await screen.findByText(/the longest/)).textContent).toMatch(/^NAS the longest, since .+, for\u00a05h\u00a01m · Checked/);
  });

  // The review of #819's second round: held to the wall's two lines, it
  // said "2 apps are down" of two ordinary names (#917).
  it("names what's down, as many as there's room for", async () => {
    const answer = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url) => {
      const res = await answer(url as string);
      if (String(url).startsWith("/api/status/history")) return res;
      const body = await res.json();
      body.results[3] = { id: "misc", up: false, status: 502, ms: 5 };
      return Response.json(body);
    });
    const named = [app("wiki", "Wiki", "Tools"), app("plex", "Plex", "Media"), app("nas", "Home Assistant", "Media"), app("misc", "Nextcloud", "Other")];
    render(<StatusPage apps={named} defaultRange="d1" announcements={[]} />);
    expect(await screen.findByText("Home Assistant and Nextcloud are down")).toBeTruthy();
  });
});

// #824: on a 320px phone with large text in a wide font, Refresh ran past
// the card's edge.
describe("the status page's summary", () => {
  it("lets Refresh go under the message when the two don't fit side by side", async () => {
    render(<StatusPage apps={APPS} defaultRange="d1" announcements={[]} />);
    const refresh = await screen.findByRole("button", { name: "Refresh" });
    expect(refresh.parentElement?.className).toMatch(/\bflex-wrap\b/);
    expect(refresh.previousElementSibling?.className).toMatch(/\bmin-w-min flex-1\b/);
    expect(refresh.className).toMatch(/\bshrink-0\b/);
  });
});
