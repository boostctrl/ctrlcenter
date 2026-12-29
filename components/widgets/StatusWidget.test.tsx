import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { ANSWER_MS, StatusProvider } from "../StatusProvider";
import StatusWidget from "./StatusWidget";
import type { AppStatus, StatusUptime } from "@/lib/status";
import type { BoardStatusStyle } from "@/lib/status-style";

// A board's status card (#1227).
const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 22, 17, 37);
// Its times are in the machine's zone, where the site has set none.
const machineZone = process.env.TZ;
beforeEach(() => {
  process.env.TZ = "UTC";
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
});
afterEach(() => {
  if (machineZone === undefined) delete process.env.TZ;
  else process.env.TZ = machineZone;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const up = (id: string, over: Partial<AppStatus> = {}) => ({ id, up: true, status: 200, ms: 23, ...over });
const down = (id: string, over: Partial<AppStatus> = {}) => ({ id, up: false, status: null, ms: 5000, ...over });
const uptimeOf = (id: string, uptime: number | null, over = {}) => ({ id, uptime, since: NOW - 40 * 24 * HOUR, bars: Array(24).fill(uptime), ...over });

function show(
  results: (AppStatus & { id: string })[],
  uptime: StatusUptime["apps"],
  props: Partial<Parameters<typeof StatusWidget>[0]> = {},
  { incident, style }: { incident?: string; style?: BoardStatusStyle } = {}
) {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(url);
      return Response.json(
        url.startsWith("/api/status/uptime") ? { range: new URL(url, "http://x").searchParams.get("range"), from: NOW - 24 * HOUR, barMs: HOUR, apps: uptime } : { checkedAt: NOW, results }
      );
    })
  );
  const incidents = incident ? [{ id: "i", title: incident, body: "", kind: "incident" as const, startsAt: "", endsAt: "", apps: [] }] : [];
  render(
    <StatusProvider incidents={incidents} style={style}>
      <StatusWidget apps={results.map(({ id }) => ({ id, name: id }))} title="" view="list" range="d1" {...props} />
    </StatusProvider>
  );
  return asked;
}
const rows = () => screen.getAllByRole("listitem");
const words = (el: HTMLElement) => el.textContent!.replace(/\u00a0/g, " ");

describe("a status card's list", () => {
  it("has each app's uptime and last response, what's down first, in words as well as colour", async () => {
    show(
      [up("Plex"), up("NAS", { warning: "Certificate expires in 5 days" }), down("Wiki", { downSince: NOW - 2 * HOUR - 5 * 60_000 }), down("Backups", { maintenance: true }), up("Push", { untimed: true, ms: 0 })],
      [uptimeOf("Plex", 99.94), uptimeOf("NAS", 100), uptimeOf("Wiki", 71.2), uptimeOf("Backups", 98), uptimeOf("Push", null)]
    );
    expect(await screen.findByText("Down for 2h 5m")).toBeTruthy();
    await screen.findByText("71.2%");
    const lines = rows().map(words);
    expect(lines).toEqual([
      "WikiDown for 2h 5muptime 71.2%",
      "BackupsUnder maintenanceuptime 98.0%",
      "NASneeds a look, Certificate expires in 5 daysuptime 100.0%23 ms",
      "Plexupuptime 99.9%23 ms",
      "Pushup—no uptime yet",
    ]);
    expect(within(rows()[0]).getByRole("link").getAttribute("href")).toBe("/status/Wiki?range=d1");
    expect(screen.getByRole("heading", { name: "Status" })).toBeTruthy();
    expect(screen.getByText("Uptime over 24 hours, last response time")).toBeTruthy();
  });

  // #833: the boards' style, as far as a row can wear it.
  it("has a pill or a bar where the boards do, and its dots with the rest", async () => {
    const results = [
      up("Plex"),
      up("NAS", { warning: "Certificate expires in 5 days" }),
      down("Wiki", { downSince: NOW - 2 * HOUR - 5 * 60_000 }),
      down("Files"),
      down("Backups", { maintenance: true }),
      up("Later", { pending: true, up: false }),
    ];
    const seen = (row: HTMLElement) => {
      const copy = row.cloneNode(true) as HTMLElement;
      for (const hidden of copy.querySelectorAll(".sr-only")) hidden.remove();
      return words(copy).replace("—", "");
    };
    show(results, [], {}, { style: "pill" });
    await screen.findByText("Down for 2h 5m");
    // The word once: under it is what more there is to say.
    expect(rows().map(seen)).toEqual([
      "WikiDownDown for 2h 5m",
      "FilesDown",
      "BackupsMaintenance",
      "NASNeeds a lookCertificate expires in 5 days23 ms",
      "PlexUp23 ms",
      "LaterWaiting for its first check",
    ]);
    // And all of it in words to a screen reader, to which a pill is nothing.
    expect(within(rows()[1]).getByText("Down", { selector: ".sr-only" })).toBeTruthy();
    expect(within(rows()[2]).getByText("Under maintenance", { selector: ".sr-only" })).toBeTruthy();
    cleanup();

    show(results, [], {}, { style: "bar" });
    await screen.findByText("Down for 2h 5m");
    expect(rows().map((r) => /state-is-(\w+)/.exec(within(r).getByRole("link").className)?.[1])).toEqual(["down", "down", "maintenance", "warning", "up", undefined]);
    cleanup();

    show(results, [], {}, { style: "border" });
    await screen.findByText("Down for 2h 5m");
    expect(document.querySelectorAll("[class*='state-is-']")).toHaveLength(0);
    expect(rows()[0].querySelector(".rounded-full.border-status-down")).toBeTruthy();
  });

  it("holds twelve, with what's down among them however far down the site's list, and says how many more", async () => {
    const many = [...Array(14)].map((_, i) => up(`app ${i + 1}`));
    const asked = show([...many, down("last")], [], { range: "d7", title: "Everything" });
    expect(await screen.findByText("Down")).toBeTruthy();
    expect(rows()).toHaveLength(12);
    expect(words(rows()[0])).toMatch(/^last/);
    expect(screen.getByRole("link", { name: "3 more apps" }).getAttribute("href")).toBe("/status?range=d7");
    // On the card's own range (#1256).
    expect(within(rows()[0]).getByRole("link").getAttribute("href")).toBe("/status/last?range=d7");
    expect(screen.getByRole("heading", { name: "Everything" })).toBeTruthy();
    expect(asked).toContain("/api/status/uptime?range=d7");
  });

  // The try-out of #1227: with eighteen down, twelve were listed and the
  // rest were only "more apps".
  it("says how many of the rest are down, and nothing of responses when none answered", async () => {
    show([...Array(18)].map((_, i) => down(`app ${i + 1}`)).concat([up("fine") as never]), []);
    expect(await screen.findByRole("link", { name: "7 more apps, 6 down" })).toBeTruthy();
    expect(screen.getByText("Uptime over 24 hours")).toBeTruthy();
  });

  it("says when an app has been checked for less than the time asked for", async () => {
    show([up("New"), up("Old")], [uptimeOf("New", 100, { since: NOW - 3 * HOUR }), uptimeOf("Old", 100, { since: NOW - 23.5 * HOUR })]);
    expect(await screen.findByText(/^Checked since 2:37 PM/)).toBeTruthy();
    expect(screen.getAllByText(/hecked since/)).toHaveLength(1);
  });

  it("says it once where it's so of every app, as on a new install", async () => {
    show([up("New"), up("Newer")], [uptimeOf("New", 100, { since: NOW - 3 * 24 * HOUR }), uptimeOf("Newer", 100, { since: NOW - 3 * 24 * HOUR - HOUR })], { range: "d30" });
    expect(await screen.findByText("Uptime over 30 days (checked since Dec 19), last response time")).toBeTruthy();
    expect(screen.getAllByText(/hecked since/)).toHaveLength(1);
    cleanup();
    // Today, a few minutes apart: since the first of them.
    show([up("New"), up("Newer")], [uptimeOf("New", 100, { since: NOW - 3 * HOUR }), uptimeOf("Newer", 100, { since: NOW - 3 * HOUR + 60_000 })]);
    expect(await screen.findByText(/^Uptime over 24 hours \(checked since 2:37 PM.*\), last response time$/)).toBeTruthy();
  });

  it("keeps a row for each app before it knows anything, and names an incident", async () => {
    show([up("Plex")], [uptimeOf("Plex", 100)], {}, { incident: "Internet is out" });
    expect(words(rows()[0])).toBe("Plex");
    expect((await screen.findByRole("link", { name: "Internet is out" })).getAttribute("href")).toBe("/status");
    await screen.findByText("100.0%");
  });

  it("takes an uptime that doesn't come as none", async () => {
    vi.useFakeTimers({ now: NOW });
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init: RequestInit) =>
        url === "/api/status"
          ? Promise.resolve(Response.json({ checkedAt: NOW, results: [up("Plex")] }))
          : new Promise((_, reject) => init.signal!.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError"))))
      )
    );
    render(
      <StatusProvider>
        <StatusWidget apps={[{ id: "Plex", name: "Plex" }]} title="" view="list" range="d1" />
      </StatusProvider>
    );
    await act(async () => void (await vi.advanceTimersByTimeAsync(ANSWER_MS - 1)));
    expect(words(rows()[0])).toBe("Plexup23 ms");
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
    expect(words(rows()[0])).toBe("Plexup—uptime not known23 ms");
    expect(screen.getByText("Can’t read the uptime right now")).toBeTruthy();
  });

  it("says so when the checks can't be read", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 })));
    render(
      <StatusProvider>
        <StatusWidget apps={[{ id: "a", name: "Plex" }]} title="" view="list" range="d1" />
      </StatusProvider>
    );
    expect(await screen.findByText("Can’t check the apps right now")).toBeTruthy();
    expect(words(rows()[0])).toBe("Plex—uptime not known");
  });
});

describe("a status card's line", () => {
  it("speaks for the apps it's about alone, under a heading only when it has one", async () => {
    show([up("Plex"), up("Seerr"), up("Jellyfin")], [], { view: "summary", some: true, title: "Media" });
    expect(words(await screen.findByText(/apps are up/))).toBe("All 3 apps are up");
    expect(screen.getByRole("heading", { name: "Media" })).toBeTruthy();
  });

  // The review of #1227: a heading stood over nothing until a push app's
  // first ping, which /api/status answers nothing for.
  it("says its apps are waiting for their first check when none has had one", async () => {
    const apps = [{ id: "Nightly", name: "Nightly" }, { id: "Weekly", name: "Weekly" }];
    show([up("Plex")], [], { view: "summary", some: true, title: "Backups", apps });
    expect(await screen.findByText("Waiting for their first check")).toBeTruthy();
    cleanup();
    show([], [], { view: "summary", apps: apps.slice(1) });
    expect(await screen.findByText("Waiting for its first check")).toBeTruthy();
  });

  it("is as it was with nothing set", async () => {
    const asked = show([up("Plex")], [], { view: "summary" });
    expect(await screen.findByText("All systems operational")).toBeTruthy();
    expect(screen.queryByRole("heading")).toBeNull();
    expect(asked).toEqual(["/api/status"]);
  });
});
