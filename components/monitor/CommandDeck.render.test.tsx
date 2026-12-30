import { describe, it, expect, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { MonitorEntry } from "@/lib/monitor";
import CommandDeck from "./CommandDeck";

// #936: the list's "and N more" was plain text, out of reach of a mouse
// and the keyboard alike; on the Integrations page it opens Problems.
const offline = (n: number): MonitorEntry =>
  ({
    id: `sonarr${n}`,
    type: "sonarr",
    label: `Sonarr ${n}`,
    configured: true,
    enabled: true,
    urlSet: true,
    actionsAllowed: false,
    error: "Couldn't connect",
    at: 1,
    data: null,
  }) as MonitorEntry;
const seven = Array.from({ length: 7 }, (_, i) => offline(i + 1));

describe("the deck's \"and N more\"", () => {
  it("is a button that shows the rest, by keyboard too", async () => {
    const show = vi.fn();
    render(<CommandDeck snapshot={seven} now={0} onShowProblems={show} />);
    const more = screen.getByRole("button", { name: "and 2 more, from Sonarr 6 and Sonarr 7" });
    await userEvent.click(more);
    expect(show).toHaveBeenCalledTimes(1);
    more.focus();
    await userEvent.keyboard("{Enter}");
    expect(show).toHaveBeenCalledTimes(2);
  });

  it("stays words where there's nothing to open", () => {
    render(<CommandDeck snapshot={seven} now={0} />);
    expect(screen.queryByRole("button", { name: /more/ })).toBeNull();
    expect(screen.getByText("and 2 more, from Sonarr 6 and Sonarr 7")).toBeTruthy();
  });
});

// #936: the ring's name said how many answer, and nothing of what's red.
describe("the deck's ring", () => {
  it("says what's offline, red or amber, as its legend does", () => {
    render(<CommandDeck snapshot={seven} now={0} />);
    expect(screen.getByRole("img", { name: "0 of 7 services answering, 7 offline" })).toBeTruthy();
    cleanup();
    // One that answered, with an error, isn't offline (#1136).
    render(<CommandDeck snapshot={[offline(1), { ...offline(2), error: "HTTP 500" } as MonitorEntry]} now={0} />);
    expect(screen.getByRole("img", { name: "0 of 2 services answering, 2 not working" })).toBeTruthy();
  });

  // #1136: "49 of 49 services answering" beside "7 stale".
  it("doesn't count a stale one as answering", () => {
    const live = { ...offline(1), id: "sonarr", label: "Sonarr", error: null, data: { upcoming: [], recent: [], health: [] } } as unknown as MonitorEntry;
    const stale = { ...live, id: "sonarr2", label: "Sonarr 2", error: "Timed out" } as MonitorEntry;
    render(<CommandDeck snapshot={[live, stale]} now={0} />);
    expect(screen.getByRole("img", { name: "1 of 2 services answering, 1 stale" })).toBeTruthy();
  });
});


// #878, #936: Library's "grabbed or imported this week" was cut short at a
// desktop's width, four totals across.
describe("the deck's totals", () => {
  it("let a total's second line run to three lines at any width", () => {
    const sonarr = { ...offline(1), id: "sonarr", label: "Sonarr", error: null, data: { upcoming: [], recent: [], health: [] } } as unknown as MonitorEntry;
    render(<CommandDeck snapshot={[sonarr]} now={0} />);
    const sub = screen.getByText("grabbed or imported this week");
    expect(sub.className).toContain("line-clamp-3");
    expect(sub.className).not.toMatch(/\btruncate\b/);
  });
});

// #1441: DNS queries had none at all.
describe("the DNS queries total's trend", () => {
  it("adds up AdGuard Home's and Pi-hole's last hour", async () => {
    const data = {
      adguard: { protectionEnabled: true, totalQueries: 100, blockedRatio: 0.1, windowLabel: null, avgProcessingMs: null, topBlocked: [], series: [] },
      pihole: { fields: [{ label: "Queries in 24 hours", value: "200", number: 200 }], share: null, trouble: [] },
    };
    const entry = (type: keyof typeof data) => ({ ...offline(1), id: type, type, label: type, error: null, data: data[type] }) as unknown as MonitorEntry;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json({ range: "hour", at: [0, 1], series: url.includes("pihole") ? { "queries-in-24-hours": [0, 200] } : { queries: [100, 100] } })));
    try {
      const { container } = render(<CommandDeck snapshot={[entry("adguard"), entry("pihole")]} now={0} />);
      // From 100 to 300, of a scale to 300.
      await vi.waitFor(() => expect(container.querySelector("li svg polyline")?.getAttribute("points")).toBe("0.0,11.7 100.0,1.0"));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// #1357: Downloads had no trend with any client but qBittorrent.
describe("the Downloads total's trend", () => {
  it("adds up every download client's last hour", async () => {
    const lite = (type: "sabnzbd" | "deluge") =>
      ({ ...offline(1), id: type, type, label: type, error: null, data: { fields: [{ label: "Down", value: "2 MB/s", number: 2_000_000 }], share: null, trouble: [] } }) as unknown as MonitorEntry;
    const fetchMock = vi.fn(async (url: string) => Response.json({ range: "hour", at: [0, 1, 2], series: { down: url.includes("deluge") ? [null, 1, 1] : [1, 1, 2] } }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      const { container } = render(<CommandDeck snapshot={[lite("sabnzbd"), lite("deluge")]} now={0} />);
      const line = () => container.querySelector("li svg polyline")?.outerHTML;
      await vi.waitFor(() => expect(line()).toBeTruthy());
      const both = line();
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/monitor/sabnzbd/history?range=hour", "/api/monitor/deluge/history?range=hour"]);
      cleanup();
      // 1, 2 and 3 together, not the 1, 1 and 2 of one of them.
      const alone = render(<CommandDeck snapshot={[lite("sabnzbd")]} now={0} />);
      await vi.waitFor(() => expect(alone.container.querySelector("li svg")).toBeTruthy());
      expect(alone.container.querySelector("li svg polyline")?.outerHTML).not.toBe(both);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// #936: "2 alerts · 11 problems" didn't say whose the alerts were.
describe("the deck's verdict", () => {
  it("says whose its alerts are", () => {
    const truenas = {
      ...offline(1),
      id: "truenas",
      type: "truenas",
      label: "NAS",
      error: null,
      data: {
        pools: [],
        apps: [],
        system: null,
        alerts: [
          { level: "critical", message: "Pool tank is DEGRADED" },
          { level: "critical", message: "Disk sdb has failed" },
        ],
      },
    } as unknown as MonitorEntry;
    render(<CommandDeck snapshot={[truenas]} now={0} />);
    // Its critical ones: its card counts the amber ones too.
    expect(screen.getByText("2 critical TrueNAS alerts")).toBeTruthy();
  });

  // #1133: Unraid's are its notifications.
  it("says whose they are when two kinds of NAS raise them", () => {
    const truenas = {
      ...offline(1),
      id: "truenas",
      type: "truenas",
      label: "NAS",
      error: null,
      data: { pools: [], apps: [], system: null, alerts: [{ level: "critical", message: "Pool tank is DEGRADED" }] },
    } as unknown as MonitorEntry;
    const unraid = {
      ...offline(2),
      id: "unraid",
      type: "unraid",
      label: "Tower",
      error: null,
      data: {
        array: { state: "STARTED", started: true, size: null, used: null, free: null, usedRatio: null },
        disks: [],
        parity: { status: "NEVER_RUN", running: false, paused: false, operation: "check", progress: null, errors: 0, startedAt: null, duration: null, speed: null },
        containers: [],
        containerTotals: { running: 0, paused: 0, stopped: 0, unhealthy: 0, total: 0 },
        notifications: {
          unread: { alert: 2, warning: 0, info: 0, total: 2 },
          notices: [
            { id: "a", level: "alert", title: "", message: "Disk 4 has read errors", description: "", at: null },
            { id: "b", level: "alert", title: "", message: "Disk 3 is disabled", description: "", at: null },
          ],
          complete: true,
        },
      },
    } as unknown as MonitorEntry;
    render(<CommandDeck snapshot={[truenas, unraid]} now={0} />);
    expect(screen.getByText("1 critical TrueNAS alert · 2 Unraid alerts")).toBeTruthy();
  });

  // #1072: "1 problem" didn't say whose.
  it("names a tile that's red for its own trouble", () => {
    const portainer = {
      ...offline(1),
      id: "portainer",
      type: "portainer",
      label: "Portainer",
      error: null,
      data: { totals: { running: 8, stopped: 0, unhealthy: 1, total: 9 }, endpoints: [], containers: [] },
    } as unknown as MonitorEntry;
    render(<CommandDeck snapshot={[portainer, offline(2)]} now={0} />);
    expect(screen.getByText("1 offline · Portainer needs fixing")).toBeTruthy();
  });
});

// #797: a total of several opened the first one's page.
describe("a total of several", () => {
  const arr = (id: string) =>
    ({ ...offline(1), id, label: id, error: null, data: { upcoming: [], recent: [], health: [] } }) as unknown as MonitorEntry;

  it("shows their cards when pressed, by mouse or keyboard", async () => {
    const show = vi.fn();
    render(<CommandDeck snapshot={[arr("Sonarr"), arr("Sonarr 4K")]} now={0} onShowSums={show} />);
    const total = screen.getByRole("button", { name: /^Library/ });
    await userEvent.click(total);
    // The ones it adds up, by id.
    expect(show).toHaveBeenCalledWith("Library", ["Sonarr", "Sonarr 4K"]);
    total.focus();
    await userEvent.keyboard("{Enter}");
    expect(show).toHaveBeenCalledTimes(2);
  });

  it("links one service's total to its page", () => {
    render(<CommandDeck snapshot={[arr("sonarr")]} now={0} onShowSums={() => {}} />);
    const total = screen.getByRole("link", { name: /^Library/ });
    expect(total.getAttribute("href")).toBe("/admin/integrations/sonarr");
    expect(total.getAttribute("target")).toBeNull();
    expect(total.textContent).not.toContain("new tab");
  });

  // The try-out of #797: a lighter service's address is its own, which
  // opened in this tab, where its card's Open opens a new one.
  it("opens a lighter service's own address in a new tab, and says so", () => {
    const pihole = {
      ...offline(1),
      id: "pihole",
      type: "pihole",
      label: "Pi-hole",
      error: null,
      data: {
        fields: [
          { label: "Queries in 24 hours", value: "500", number: 500 },
          { label: "Blocked", value: "12", number: 12 },
        ],
        share: null,
        trouble: [],
      },
    } as unknown as MonitorEntry;
    render(<CommandDeck snapshot={[pihole]} now={0} onShowSums={() => {}} />);
    const total = screen.getByRole("link", { name: /^DNS queries.*\(opens in a new tab\)$/ });
    expect(total.getAttribute("href")).toBe("/admin/integrations/pihole");
    expect(total.getAttribute("target")).toBe("_blank");
    expect(total.getAttribute("rel")).toBe("noreferrer");
  });

  // #1116: Emby's streams, a lighter integration's, are in the one total.
  it("adds Emby's streams to Streams", () => {
    const emby = {
      ...offline(1),
      id: "emby",
      type: "emby",
      label: "Emby",
      error: null,
      data: {
        fields: [
          { label: "Streams", value: "3", number: 3 },
          { label: "Transcoding", value: "1", number: 1 },
        ],
        share: null,
        trouble: [],
      },
    } as unknown as MonitorEntry;
    const jellyfin = {
      ...offline(2),
      id: "jellyfin",
      type: "jellyfin",
      label: "Jellyfin",
      error: null,
      data: { version: "", streamCount: 2, transcodeCount: 0, sessions: [] },
    } as unknown as MonitorEntry;
    render(<CommandDeck snapshot={[emby, jellyfin]} now={0} onShowSums={() => {}} />);
    const total = screen.getByRole("link", { name: /^Streams/ });
    expect(total.textContent).toContain("5");
    expect(total.textContent).toContain("1 transcoding");
    expect(total.getAttribute("href")).toBe("/admin/integrations/streams");
  });

  // #1103: its row in the list of problems still opened in this tab.
  it("opens a lighter service's problem in a new tab, and says so", () => {
    const pihole = {
      ...offline(1),
      id: "pihole",
      type: "pihole",
      label: "Pi-hole",
      error: null,
      data: {
        fields: [{ label: "Queries in 24 hours", value: "500", number: 500 }],
        share: null,
        trouble: [{ rule: 0, text: "Blocking is off" }],
      },
    } as unknown as MonitorEntry;
    render(<CommandDeck snapshot={[pihole]} now={0} onShowSums={() => {}} />);
    const row = screen.getByRole("link", { name: /Blocking is off.*Pi-hole\s*\(opens in a new tab\)$/ });
    expect(row.getAttribute("target")).toBe("_blank");
    expect(row.getAttribute("rel")).toBe("noreferrer");
  });
});
