import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ArrDetail as ArrDetailData } from "@/lib/services/arr";

// The viewer's zone (#752): this runtime's own, unnamed, unless a test sets
// another.
const zone = vi.hoisted(() => {
  const local = { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, zoneTag: "" };
  return { local, value: local };
});
vi.mock("@/components/PrefsProvider", () => ({ useViewerZone: () => zone.value }));

const { default: ArrDetail } = await import("./ArrDetail");

// Sonarr's and Radarr's page (#510) on the page kit (#508).
const HOUR = 3_600_000;
const now = Date.now();
const extras = {
  queue: [],
  queueTotal: 0,
  missing: [],
  missingTotal: 0,
  disks: [],
  library: null,
  links: { home: "http://sonarr.lan", queue: "http://sonarr.lan/activity/queue", missing: "http://sonarr.lan/wanted/missing" },
};
const data: ArrDetailData = {
  ...extras,
  upcoming: [{ title: "Severance", subtitle: "S02E07", at: now + 30 * HOUR }],
  recent: Array.from({ length: 12 }, (_, i) => ({
    title: `Show ${i + 1}`,
    subtitle: `S01E0${(i % 9) + 1}`,
    event: i % 2 ? "grabbed" : "imported",
    at: now - (i + 1) * HOUR,
  })),
  health: [
    { type: "notice", message: "Update available" },
    { type: "error", message: "All download clients are unavailable" },
    { type: "warning", message: "Indexer unavailable" },
  ],
};

describe("ArrDetail", () => {
  it("lists the health checks most severe first, with their kind", () => {
    render(<ArrDetail kind="sonarr" data={data} />);
    const health = screen.getByRole("region", { name: "Health" });
    const rows = within(health).getAllByRole("listitem").map((li) => li.textContent);
    expect(rows).toEqual([
      "All download clients are unavailableError",
      "Indexer unavailableWarning",
      "Update availableNotice",
    ]);
  });

  // #1138: with its health unread, it said "Healthy" in green.
  it("doesn't call it healthy when its health couldn't be read", () => {
    render(<ArrDetail kind="sonarr" data={{ ...data, health: [], unread: ["health"] }} />);
    expect(screen.queryByText("Healthy")).toBeNull();
    expect(screen.getByText("Health").parentElement!.textContent).toBe("Health—Couldn't be read");
  });

  // #1398's try-out: "The queue is empty", over ten that were stuck.
  it("doesn't call the queue empty, or nothing missing, when they couldn't be read", () => {
    render(<ArrDetail kind="sonarr" data={{ ...data, unread: ["queue", "missing"] }} />);
    expect(screen.queryByText("The queue is empty")).toBeNull();
    expect(screen.queryByText("Nothing is missing.")).toBeNull();
    expect(screen.getByText("Queue", { selector: "span" }).parentElement!.textContent).toBe("Queue—Couldn't be read");
    screen.getByText("What's missing couldn't be read.");
  });

  it("doesn't say nothing is scheduled when its calendar couldn't be read", () => {
    render(<ArrDetail kind="sonarr" data={{ ...data, upcoming: [], unread: ["calendar"] }} />);
    screen.getByText("Its calendar couldn't be read.");
    expect(screen.queryByText(/in the next two weeks/)).toBeNull();
  });

  it("doesn't say nothing landed when its history couldn't be read", () => {
    render(<ArrDetail kind="sonarr" data={{ ...data, recent: [], unread: ["history"] }} />);
    expect(screen.getByText("This week", { selector: "span" }).parentElement!.textContent).toBe("This week—Couldn't be read");
    // In place of a chart of nothing, and of the list.
    expect(screen.getAllByText("Its history couldn't be read.")).toHaveLength(2);
    expect(screen.queryByText("Grabbed", { exact: true })).toBeNull();
    expect(screen.queryByText("Nothing grabbed or imported lately.")).toBeNull();
  });

  it("shows eight of a long queue, and the rest when asked", () => {
    const queue = Array.from({ length: 40 }, (_, i) => ({ title: `Show ${i}`, subtitle: "S01E01", progress: 1, status: "warning", timeLeft: null, size: null }));
    render(<ArrDetail kind="sonarr" data={{ ...data, queue, queueTotal: 40 }} />);
    const rows = () => within(screen.getByRole("region", { name: /^Queue/ })).getAllByRole("listitem");
    expect(rows()).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Show all 40" }));
    expect(rows()).toHaveLength(40);
  });

  // #702: the total counted the last seven days by the calendar, its parts
  // the last 7×24 hours, so a grab just under a week ago counted in one.
  it("counts this week, and what was grabbed and imported in it, over the same days", () => {
    const DAY = 24 * HOUR;
    // At noon: in the last minute before midnight, a minute inside the last
    // 7×24 hours is on the first of the seven days.
    const noon = new Date(now);
    noon.setHours(12, 0, 0, 0);
    const at = noon.getTime();
    vi.useFakeTimers({ now: at, toFake: ["Date"] });
    try {
      const week = [
        ...Array.from({ length: 8 }, (_, i) => ({ event: "imported" as const, at: at - (i + 1) * HOUR })),
        ...Array.from({ length: 12 }, (_, i) => ({ event: "grabbed" as const, at: at - (i + 1) * HOUR })),
        // Inside the last 7×24 hours, but before the first of the seven days.
        { event: "grabbed" as const, at: at - 7 * DAY + 60_000 },
      ];
      render(<ArrDetail kind="sonarr" data={{ ...data, week }} />);
      const tile = screen.getByText("This week", { selector: "span" }).closest("div");
      expect(tile?.textContent).toBe("This week2012 grabbed · 8 imported");
    } finally {
      vi.useRealTimers();
    }
  });

  // #752: the next airing's day and time were the browser's, whatever zone
  // the viewer chose in Preferences.
  it("says when the next airing is in the viewer's zone, named where it isn't the site's", () => {
    // Friday 3 PM in Chicago is Saturday 5 AM in Tokyo; the airing is
    // Saturday 1 AM in Chicago, Saturday 3 PM in Tokyo.
    vi.useFakeTimers({ now: Date.parse("2026-07-10T20:00:00Z"), toFake: ["Date"] });
    const airing = { ...data, upcoming: [{ title: "Severance", subtitle: "S02E07", at: Date.parse("2026-07-11T06:00:00Z") }] };
    const coming = () => within(screen.getByRole("region", { name: "Coming up" })).getByRole("listitem").textContent;
    try {
      zone.value = { timezone: "America/Chicago", zoneTag: "" };
      const { unmount } = render(<ArrDetail kind="sonarr" data={airing} />);
      expect(coming()).toBe("Jul11SeveranceS02E07Tomorrow · 1:00 AM");
      unmount();
      zone.value = { timezone: "Asia/Tokyo", zoneTag: "Tokyo" };
      render(<ArrDetail kind="sonarr" data={airing} />);
      expect(coming()).toBe("Jul11SeveranceS02E07Today · 3:00 PM Tokyo");
      expect(screen.getByText("Next up", { selector: "span" }).closest("div")?.textContent).toMatch(/^Next upToday/);
    } finally {
      zone.value = zone.local;
      vi.useRealTimers();
    }
  });

  // The persona audit of 2026-12-27: Radarr's page said a day early, west of
  // London, what the calendar and the Media page dated right.
  it("gives a film's release its own day in any zone", () => {
    // 12:30 AM on December 27 in Chicago, 7:30 PM that day in Auckland.
    vi.useFakeTimers({ now: Date.parse("2026-12-27T06:30:00Z"), toFake: ["Date"] });
    const films = {
      ...data,
      upcoming: [
        { title: "Out today", subtitle: "2026 · Digital", at: Date.parse("2026-12-27T00:00:00Z") },
        { title: "Paper Harbour", subtitle: "2026 · Digital", at: Date.parse("2026-12-28T00:00:00Z") },
      ],
    };
    try {
      for (const timezone of ["America/Chicago", "Pacific/Auckland"]) {
        zone.value = { timezone, zoneTag: "" };
        const { unmount } = render(<ArrDetail kind="radarr" data={films} />);
        const rows = within(screen.getByRole("region", { name: "Coming up" })).getAllByRole("listitem");
        expect(rows.map((r) => r.textContent)).toEqual(["Dec27Out today2026 · DigitalToday", "Dec28Paper Harbour2026 · DigitalTomorrow"]);
        expect(screen.getByText("Next up", { selector: "span" }).closest("div")?.textContent).toMatch(/^Next upTodayOut today/);
        unmount();
      }
    } finally {
      zone.value = zone.local;
      vi.useRealTimers();
    }
  });

  // #1398: it stopped at six, with no word of the rest.
  it("shows the first six coming up, and all of them when asked", () => {
    const upcoming = Array.from({ length: 9 }, (_, i) => ({ title: `Show ${i}`, subtitle: "S01E01", at: null }));
    render(<ArrDetail kind="sonarr" data={{ ...data, upcoming }} />);
    const card = screen.getByRole("region", { name: /^Coming up/ });
    expect(within(card).getAllByRole("listitem")).toHaveLength(6);
    fireEvent.click(within(card).getByRole("button"));
    expect(within(card).getAllByRole("listitem")).toHaveLength(9);
  });

  it("leads with the errors when there are any", () => {
    render(<ArrDetail kind="sonarr" data={data} />);
    const tile = screen.getByText("Health", { selector: "span" }).closest("div");
    expect(tile?.textContent).toBe("Health1error1 warning");
  });

  it("shows the first eight recent rows, and the rest on request", () => {
    render(<ArrDetail kind="radarr" data={data} />);
    const recent = screen.getByRole("region", { name: /Recent activity/ });
    expect(within(recent).getAllByRole("listitem")).toHaveLength(8);
    fireEvent.click(within(recent).getByRole("button", { name: "Show all 12" }));
    expect(within(recent).getAllByRole("listitem")).toHaveLength(12);
    expect(within(recent).getByRole("button", { name: "Show fewer" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("says so when nothing is coming up or has happened lately", () => {
    render(<ArrDetail kind="sonarr" data={{ ...extras, upcoming: [], recent: [], health: [] }} />);
    expect(screen.getByText("Nothing scheduled in the next two weeks.")).toBeDefined();
    expect(screen.getByText("Nothing grabbed or imported lately.")).toBeDefined();
    expect(screen.getByText("Healthy")).toBeDefined();
    expect(screen.queryByRole("region", { name: "Health" })).toBeNull();
    // An empty queue takes no room; nothing missing says so.
    expect(screen.queryByRole("region", { name: /Queue/ })).toBeNull();
    expect(screen.getByText("Nothing is missing.")).toBeDefined();
  });

  // #1475: its card said "1 download stuck", and its page never "stuck".
  it("says how many are stuck, and how where they agree", () => {
    const hint = (...states: (string | undefined)[]) => {
      const queue = states.map((state, i) => ({ title: `T${i}`, subtitle: "", progress: 1, status: "warning", timeLeft: null, size: null, ...(state ? { state } : {}) }));
      const { unmount } = render(<ArrDetail kind="sonarr" data={{ ...data, queue, queueTotal: 4 }} />);
      const said = screen.getByText("Queue", { selector: "span.section-label" }).closest("div")!.textContent;
      unmount();
      return said;
    };
    expect(hint("Import pending", "Import pending")).toBe("Queue42 stuck: import pending");
    expect(hint("Import pending", "Download failed")).toBe("Queue42 stuck");
    expect(hint(undefined)).toBe("Queue41 stuck");
  });

  it("shows what's downloading, missing and the disks, each row opening in the service (#522, #523)", () => {
    render(
      <ArrDetail
        kind="sonarr"
        data={{
          ...data,
          queue: [
            {
              title: "Severance",
              subtitle: "S02E03",
              progress: 0.62,
              status: "downloading",
              timeLeft: "00:14:10",
              size: 2 * 1024 ** 3,
              poster: "https://art.example/severance.jpg",
              href: "http://sonarr.lan/series/severance",
            },
            { title: "Slow Horses", subtitle: "S04E02", progress: 1, status: "warning", timeLeft: null, size: null },
          ],
          queueTotal: 2,
          missing: [{ title: "Andor", subtitle: "S02E07", at: now - 48 * HOUR, href: "http://sonarr.lan/series/andor" }],
          missingTotal: 23,
          disks: [{ path: "/tv", free: 2 * 1024 ** 4, total: 20 * 1024 ** 4 }],
        }}
      />
    );
    const queue = screen.getByRole("region", { name: /Queue/ });
    expect(within(queue).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "SeveranceS02E03 · 2.0 GiB · 14m leftDownloading62%",
      // No artwork: the title's initial stands in for the poster.
      "SSlow HorsesS04E02Needs a look100%",
    ]);
    const link = within(queue).getByRole("link", { name: "Severance" });
    expect(link.getAttribute("href")).toBe("http://sonarr.lan/series/severance");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(queue.querySelector("img")?.getAttribute("src")).toBe("https://art.example/severance.jpg");
    // One that's stuck puts the queue first, above the health list (#1398).
    expect(screen.getAllByRole("region").map((r) => r.getAttribute("aria-label") ?? r.textContent?.slice(0, 5))[0]).toMatch(/^Queue/);
    // The stuck import shows in the headline tile.
    expect(screen.getByText("Queue", { selector: "span.section-label" }).closest("div")?.textContent).toBe("Queue21 stuck");
    const missing = screen.getByRole("region", { name: /Missing/ });
    expect(within(missing).getByRole("link", { name: /See them all/ }).getAttribute("href")).toBe("http://sonarr.lan/wanted/missing");
    expect(within(screen.getByRole("region", { name: /Disk space/ })).getByRole("listitem").textContent).toBe("/tv2.0 TiB free of 20 TiB90% used");
  });
});

// #918: "Coming up" and "Disk space" were stretched to their neighbours'
// height, with a large empty space under their lists.
describe("ArrDetail's paired cards", () => {
  it("are each as tall as their own rows", () => {
    render(<ArrDetail kind="sonarr" data={data} />);
    for (const name of ["Coming up", "Disk space"]) {
      const grid = screen.getByRole("region", { name: new RegExp(`^${name}`) }).parentElement!;
      expect(grid.className, name).toContain("lg:items-start");
    }
  });
});
