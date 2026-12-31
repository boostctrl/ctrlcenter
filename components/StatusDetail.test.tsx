import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import StatusDetail from "./StatusDetail";

vi.mock("./PrefsProvider", () => ({
  useLocalePrefs: () => ({ timezone: "UTC", zoneTag: "" }),
  useViewerZone: () => ({ timezone: "UTC", zoneTag: "", timeFormat: "12h" }),
  useLookPrefs: () => ({ surfaceIsLight: false }),
}));
vi.mock("./usePolling", () => ({ usePolling: () => vi.fn() }));
afterEach(() => vi.restoreAllMocks());

describe("status detail check configuration (#898)", () => {
  it.each([
    ["dns", 5353, "127.0.0.1:5353"],
    ["tcp", 9000, "127.0.0.1:9000"],
  ] as const)("shows the configured %s port in the target, tooltip and Port row", (type, port, target) => {
    render(<StatusDetail app={{ id: "resolver", name: "Resolver", icon: "", subtitle: "", url: "http://127.0.0.1:81" }} check={{ type, port, url: "http://127.0.0.1:81", expectStatus: "" }} defaultRange="d1" isAdmin />);
    expect(screen.getByText(target).getAttribute("title")).toBe(target);
    expect(screen.getByText("Port").nextElementSibling?.textContent).toBe(String(port));
  });
});

describe("status detail check configuration for every kind (#902)", () => {
  const show = (check: { type: "icmp" | "json" | "tls" | "push" | "dns"; port?: number | null; expectStatus?: string; dnsName?: string; url?: string }, url = "http://127.0.0.1:81") =>
    render(<StatusDetail app={{ id: "x", name: "X", icon: "", subtitle: "", url }} check={{ port: null, expectStatus: "", url, ...check }} defaultRange="d1" isAdmin />);
  const row = (term: string) => screen.getByText(term).nextElementSibling?.textContent;

  it("gives ping no port", () => {
    show({ type: "icmp" });
    expect(row("Target")).toBe("127.0.0.1");
  });
  it("gives a JSON check its whole address and its expected status", () => {
    show({ type: "json", expectStatus: "200" }, "http://nas:81/api/health");
    expect(row("Target")).toBe("http://nas:81/api/health");
    expect(row("Expected status")).toBe("200");
  });
  it("gives TLS its port", () => {
    show({ type: "tls", port: 5001 }, "https://nas.lan");
    expect(row("Target")).toBe("nas.lan:5001");
    expect(row("Port")).toBe("5001");
  });
  it("gives a check with an address of its own that one (#1406)", () => {
    show({ type: "json", url: "http://192.168.1.20:2283/api" }, "https://photos.example.com");
    expect(row("Target")).toBe("http://192.168.1.20:2283/api");
  });
  it("says a push check contacts nothing", () => {
    show({ type: "push" }, "http://nas.lan");
    expect(row("Target")).toBe("None: it waits to be pinged");
  });
  it("says what a DNS check looks up", () => {
    show({ type: "dns", dnsName: "home.lan" });
    expect(row("Looks up")).toBe("home.lan");
    cleanup();
    show({ type: "dns" });
    expect(row("Looks up")).toBe("example.com, to see that the server answers");
  });
});

describe("status detail for the household (#803)", () => {
  it("leaves the check's configuration to an admin", () => {
    render(<StatusDetail app={{ id: "nas", name: "NAS", icon: "", subtitle: "", url: "http://nas.lan" }} check={{ type: "http", url: "http://nas.lan", port: null, expectStatus: "200-399" }} defaultRange="d1" isAdmin={false} />);
    expect(screen.queryByText("Check configuration")).toBeNull();
    expect(screen.queryByText("200-399")).toBeNull();
  });

  // #982: "Backups · 127.0.0.1:9" meant nothing to a member.
  it("gives the household the subtitle alone, and the admin the address beside it", () => {
    const app = { id: "old-nas", name: "Old NAS", icon: "", subtitle: "Backups", url: "http://127.0.0.1:9" };
    const check = { type: "http" as const, url: app.url, port: null, expectStatus: "" };
    const { unmount } = render(<StatusDetail app={app} check={check} defaultRange="d1" isAdmin={false} />);
    expect(screen.getByText("Backups")).toBeTruthy();
    expect(screen.queryByText(/127\.0\.0\.1/)).toBeNull();
    unmount();
    render(<StatusDetail app={app} check={check} defaultRange="d1" isAdmin />);
    expect(screen.getByText("Backups · 127.0.0.1:9")).toBeTruthy();
  });
});

// #873, #917: a push app with no reading reads as every page says it, once
// the statuses have come, and "Checking…" until then.
describe("status detail for an app waiting for its first check", () => {
  it("says so once /api/status has answered without it", async () => {
    vi.doUnmock("./usePolling");
    vi.resetModules();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.startsWith("/api/status/history") ? new Response(null, { status: 404 }) : Response.json({ checkedAt: Date.now(), results: [] })
      )
    );
    try {
      const { default: Detail } = await import("./StatusDetail");
      render(<Detail app={{ id: "job", name: "Backups", icon: "", subtitle: "", url: "http://nas.lan" }} check={{ type: "push", url: "http://nas.lan", port: null, expectStatus: "" }} defaultRange="d1" isAdmin />);
      await screen.findByText("Waiting for its first check");
      // Its history hasn't come, which isn't that there's none.
      expect(screen.getAllByText("Loading its history…")).toHaveLength(2);
      expect(screen.queryByText(/recorded history/)).toBeNull();
      cleanup();
      // One that's timed has a chart of that too, on its way (#1427).
      render(<Detail app={{ id: "nas", name: "NAS", icon: "", subtitle: "", url: "http://nas.lan" }} check={{ type: "http", url: "http://nas.lan", port: null, expectStatus: "" }} defaultRange="d1" isAdmin />);
      expect(screen.getAllByText("Loading its history…")).toHaveLength(3);
      expect(screen.queryByText("No response-time samples yet.")).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // It was red: a check that's waiting isn't up, but it isn't down either.
  it("isn't drawn as down, and says it can't check when nothing answers", async () => {
    vi.doUnmock("./usePolling");
    vi.resetModules();
    const { default: Detail } = await import("./StatusDetail");
    const show = (answer: () => Response) => {
      vi.stubGlobal("fetch", vi.fn(async () => answer()));
      return render(<Detail app={{ id: "job", name: "Backups", icon: "", subtitle: "", url: "http://nas.lan" }} check={{ type: "push", url: "http://nas.lan", port: null, expectStatus: "" }} defaultRange="d1" isAdmin />);
    };
    try {
      const { container, unmount } = show(() => Response.json({ checkedAt: Date.now(), results: [{ id: "job", up: false, status: null, ms: 0, pending: true }] }));
      const words = await screen.findByText("Waiting for its first check");
      expect(words.className).not.toContain("text-status");
      expect(container.querySelector(".glass-card")!.className).not.toContain("ring-status");
      unmount();
      show(() => new Response("", { status: 500 }));
      await screen.findByText("Can’t check it right now");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// #983: each range's uptime showed twice, in its tile and again in the
// graph's heading (and the latency in the response-time heading).
describe("status detail's figures", () => {
  it("are said once, in the ranges' tiles", async () => {
    vi.doUnmock("./usePolling");
    vi.resetModules();
    const w = (v: number) => ({ h1: v, d1: v, d7: v, d30: v, d90: v });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.startsWith("/api/status/history")
          ? Response.json({
              generatedAt: Date.now(),
              app: {
                id: "nas",
                uptime: { h1: 100, d1: 99.5, d7: 99, d30: 98.25, d90: 97.5 },
                latency: { ...w(0), h1: { avg: 12, max: 40 }, d1: { avg: 15, max: 60 }, d7: { avg: 16, max: 70 }, d30: { avg: 18, max: 90 }, d90: { avg: 21, max: 120 } },
                series: { h1: [], d1: [{ at: "2026-12-14T10", uptime: 99.5, ms: 15 }], d7: [], d30: [], d90: [] },
                since: 0,
                downSince: null,
                outages: [],
              },
            })
          : Response.json({ checkedAt: Date.now(), results: [{ id: "nas", up: true, status: 200, ms: 9 }] })
      )
    );
    try {
      const { default: Detail } = await import("./StatusDetail");
      render(<Detail app={{ id: "nas", name: "NAS", icon: "", subtitle: "", url: "http://nas.lan" }} check={{ type: "http", url: "http://nas.lan", port: null, expectStatus: "" }} defaultRange="d1" isAdmin={false} />);
      await screen.findByText("Uptime over 24h");
      // The tiles, and a phone's list in their place (#1477).
      const phone = screen.getByRole("list", { name: "Uptime" });
      expect(within(phone).getAllByRole("listitem")[1].textContent).toBe("24havg 15\u00a0ms · max 60\u00a0ms99.5%");
      expect(screen.getAllByText("99.5%").filter((n) => !phone.contains(n))).toHaveLength(1);
      expect(screen.getAllByText(/avg 15\s*ms · max 60\s*ms/).filter((n) => !phone.contains(n))).toHaveLength(1);
      expect(screen.getByText("Response time over 24h").textContent).toBe("Response time over 24h");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// #1477: on a new install "since Dec 30" had each range take two lines.
describe("an app's ranges on a phone", () => {
  it("say once under them where the short ones count from", async () => {
    vi.doUnmock("./usePolling");
    vi.resetModules();
    const w = (v: number) => ({ h1: v, d1: v, d7: v, d30: v, d90: v });
    let since = Date.now() - 1_800_000;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.startsWith("/api/status/history")
          ? Response.json({ generatedAt: Date.now(), app: { id: "nas", uptime: w(100), latency: { h1: null, d1: null, d7: null, d30: null, d90: null }, series: { h1: [], d1: [], d7: [], d30: [], d90: [] }, since, downSince: null, outages: [] } })
          : Response.json({ checkedAt: Date.now(), results: [] })
      )
    );
    const { default: Detail } = await import("./StatusDetail");
    const show = async () => {
      const { unmount } = render(<Detail app={{ id: "nas", name: "NAS", icon: "", subtitle: "", url: "" }} check={{ type: "http", url: "", port: null, expectStatus: "" }} defaultRange="d1" isAdmin={false} />);
      const list = screen.getByRole("list", { name: "Uptime" });
      await waitFor(() => expect(list.textContent).toContain("100.0%"));
      const said = [within(list).queryByText(/since/), list.nextElementSibling?.textContent ?? null];
      unmount();
      return said;
    };
    try {
      expect(await show()).toEqual([null, expect.stringMatching(/^1h: since \d+:\d\d\s[AP]M · 24h to 90d: since [A-Z][a-z]{2} \d+$/)]);
      since = Date.now() - 20 * 86_400_000;
      expect(await show()).toEqual([null, expect.stringMatching(/^30d to 90d: since /)]);
      since = 0;
      expect(await show()).toEqual([null, null]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// #1359, #1342.
describe("a push check, and one that was changed", () => {
  it("has a push check's last ping for an admin, and says where an earlier check's outages begin", async () => {
    vi.doUnmock("./usePolling");
    vi.resetModules();
    const w = (v: number | null) => ({ h1: v, d1: v, d7: v, d30: v, d90: v });
    const H = 3_600_000;
    const now = Date.now();
    const ended = (hoursAgo: number) => ({ startMs: now - hoursAgo * H, endMs: now - (hoursAgo - 1) * H, downMs: H, exact: true, recorded: true });
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        if (url === "/api/apps/pushes") return Response.json({ job: { last: now - H, due: now + 23 * H } });
        if (url.startsWith("/api/status/history"))
          return Response.json({ generatedAt: now, app: { id: "job", uptime: w(99), latency: w(null), series: { h1: [], d1: [], d7: [], d30: [], d90: [] }, since: 0, changed: now - 10 * H, downSince: null, outages: [ended(5), ended(20), ended(40)] } });
        return Response.json({ checkedAt: now, results: [{ id: "job", up: true, status: 0, ms: 0 }] });
      })
    );
    try {
      const { default: Detail } = await import("./StatusDetail");
      const show = (isAdmin: boolean) => render(<Detail app={{ id: "job", name: "Backup", icon: "", subtitle: "", url: null }} check={{ type: "push", url: "", port: null, expectStatus: "" }} defaultRange="d1" isAdmin={isAdmin} />);
      const { unmount } = show(true);
      await screen.findByText(/^Last ping/);
      screen.getByText(/^Next due/);
      const rows = () => within(screen.getByText("Outages").parentElement!).getAllByRole("listitem").map((li) => /^Its check changed .* The outages below are from before\.$/.test(li.textContent!));
      expect(rows()).toEqual([false, true, false, false]);
      unmount();
      asked.length = 0;
      show(false);
      await waitFor(() => expect(rows()).toHaveLength(4));
      // Admins alone may ask, and are told.
      expect(asked).not.toContain("/api/apps/pushes");
      expect(screen.queryByText(/^Last ping/)).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// #1397: an admin came to say what was going on, and found nowhere to.
describe("an outage still going on", () => {
  it("leads an admin to post an incident, and no one else", async () => {
    vi.doUnmock("./usePolling");
    vi.resetModules();
    const w = (v: number | null) => ({ h1: v, d1: v, d7: v, d30: v, d90: v });
    const start = Date.now() - 3_600_000;
    const ended = { startMs: start - 86_400_000, endMs: start - 80_000_000, downMs: 6_400_000, recorded: true };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.startsWith("/api/status/history")
          ? Response.json({
              generatedAt: Date.now(),
              app: { id: "nas", uptime: w(99), latency: w(null), series: { h1: [], d1: [], d7: [], d30: [], d90: [] }, since: 0, downSince: start, outages: [{ startMs: start, endMs: null, downMs: 3_600_000, exact: true }, ended] },
            })
          : Response.json({ checkedAt: Date.now(), results: [{ id: "nas", up: false, status: 503, ms: 9 }] })
      )
    );
    try {
      const { default: Detail } = await import("./StatusDetail");
      const show = (isAdmin: boolean) =>
        render(<Detail app={{ id: "nas", name: "NAS", icon: "", subtitle: "", url: "http://nas.lan" }} check={{ type: "http", url: "http://nas.lan", port: null, expectStatus: "" }} defaultRange="d1" isAdmin={isAdmin} />);
      const { unmount } = show(true);
      const link = await screen.findByRole("link", { name: "Post an incident" });
      // Only a sign-in's answer has it (#1400).
      expect(screen.queryByRole("link", { name: "Count that as up" })).toBeNull();
      expect(link.getAttribute("href")).toBe(`/admin/announcements?add=incident&app=nas&since=${start}`);
      expect(link.closest("li")!.textContent).toContain("ongoing");
      unmount();
      show(false);
      await screen.findByText("ongoing");
      expect(screen.queryByRole("link", { name: "Post an incident" })).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// #1197: focus was left on nothing once a note's field closed.
describe("an outage's note", () => {
  // On a busy device, frames come before the row is drawn with what was saved.
  it.each(["", " on a busy device"])("gives focus back to its button, a first one's and a deleted one's too%s", async (busy) => {
    if (busy) vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => (queueMicrotask(() => f(0)), 0));
    vi.doUnmock("./usePolling");
    vi.resetModules();
    const w = (v: number) => ({ h1: v, d1: v, d7: v, d30: v, d90: v });
    const start = Date.now() - 3_600_000;
    let note: string | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (init?.method === "PUT") {
          note = JSON.parse(String(init.body)).note || undefined;
          return Response.json({});
        }
        return url.startsWith("/api/status/history")
          ? Response.json({
              generatedAt: Date.now(),
              app: { id: "nas", uptime: w(99), latency: { ...w(0), h1: null, d1: null, d7: null, d30: null, d90: null }, series: { h1: [], d1: [], d7: [], d30: [], d90: [] }, since: 0, downSince: null, outages: [{ startMs: start, endMs: start + 600_000, downMs: 600_000, recorded: true, note }] },
            })
          : Response.json({ checkedAt: Date.now(), results: [{ id: "nas", up: true, status: 200, ms: 9 }] });
      })
    );
    try {
      const user = userEvent.setup();
      const { default: Detail } = await import("./StatusDetail");
      render(<Detail app={{ id: "nas", name: "NAS", icon: "", subtitle: "", url: "http://nas.lan" }} check={{ type: "http", url: "http://nas.lan", port: null, expectStatus: "" }} defaultRange="d1" isAdmin />);
      const focused = (name: string | RegExp) => waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name })));
      await user.click(await screen.findByRole("button", { name: "Add note" }));
      await user.keyboard("{Escape}");
      await focused("Add note");
      await user.click(screen.getByRole("button", { name: "Add note" }));
      await user.keyboard("New disk{Enter}");
      await screen.findByText("New disk");
      await focused(/^Edit incident note/);
      await user.click(screen.getByRole("button", { name: /^Edit incident note/ }));
      await user.clear(screen.getByRole("textbox"));
      await user.keyboard("{Enter}");
      await user.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Delete" }));
      await focused("Add note");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// #833: as the Status page's rows, and never the boards' own style.
describe("status detail in the Status page's style", () => {
  const show = async (style?: "dot" | "pill" | "bar") => {
    vi.doUnmock("./usePolling");
    vi.resetModules();
    const { default: Detail } = await import("./StatusDetail");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.startsWith("/api/status/history") ? Response.json({ apps: [] }) : Response.json({ checkedAt: Date.now(), results: [{ id: "nas", up: false, status: null, ms: null }] })
      )
    );
    const { container } = render(
      <Detail app={{ id: "nas", name: "NAS", icon: "", subtitle: "", url: "http://nas.lan" }} check={{ type: "http", url: "http://nas.lan", port: null, expectStatus: "" }} defaultRange="d1" isAdmin={false} style={style} />
    );
    await screen.findByText(/Not working/);
    return container;
  };
  it("has a word, a bar, or the dot", async () => {
    expect((await show("pill")).querySelector(".state-word.state-is-down")?.textContent).toBe("Down");
    cleanup();
    const bar = await show("bar");
    expect(bar.querySelector(".state-bar.state-is-down")).not.toBeNull();
    expect(bar.querySelector(".state-word")).toBeNull();
    cleanup();
    expect((await show()).querySelector(".state-is-down")).toBeNull();
    vi.unstubAllGlobals();
  });
});
