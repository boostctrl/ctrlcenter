import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import { StatusProvider } from "../StatusProvider";
import AttentionWidget from "./AttentionWidget";
import type { AppStatus } from "@/lib/status";
import type { AttentionIntegrations, AttentionLine } from "@/lib/widgets/attention-shape";
import type { Who } from "@/lib/visibility";

// A board's Needs a look card (#1230): its lines together, the apps' and the
// integrations', and what it says with none.
const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 28, 17, 37);
beforeEach(() => void vi.useFakeTimers({ now: NOW, toFake: ["Date"] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const up = (id: string, over: Partial<AppStatus> = {}) => ({ id, up: true, status: 200, ms: 23, ...over });
const down = (id: string, over: Partial<AppStatus> = {}) => ({ id, up: false, status: null, ms: 5000, ...over });
const line = (level: AttentionLine["level"], name: string, says: string, over: Partial<AttentionLine> = {}): AttentionLine => ({ level, name, says, ...over });
const fine: AttentionIntegrations = { lines: [], beyond: 0, of: 3, waiting: false };

function show({
  results = [],
  answer,
  integrations = fine,
  who = "admin",
  incident,
  title = "",
}: {
  results?: (AppStatus & { id: string })[];
  // What /api/status does, when it isn't to answer with `results`.
  answer?: () => Promise<Response>;
  integrations?: Partial<AttentionIntegrations>;
  who?: Who;
  incident?: string;
  title?: string;
}) {
  const fetched = vi.fn(answer ?? (async () => Response.json({ checkedAt: NOW, results })));
  vi.stubGlobal("fetch", fetched);
  const incidents = incident ? [{ id: "i", title: incident, body: "", kind: "incident" as const, startsAt: "", endsAt: "", apps: [] }] : [];
  render(
    <StatusProvider incidents={incidents} who={who} enabled={results.length > 0 || answer !== undefined}>
      <AttentionWidget
        title={title}
        admin={who === "admin"}
        apps={(answer ? [up("Wiki")] : results).map(({ id }) => ({ id, name: id }))}
        integrations={{ ...fine, ...integrations }}
      />
    </StatusProvider>
  );
  return fetched;
}
const text = (el: Element) => el.textContent!.replace(/\u00a0/g, " ");
const rows = () => screen.queryAllByRole("listitem").map(text);
const card = () => text(document.querySelector(".glass-card")!);

describe("a Needs a look card", () => {
  it("has a line each, the worst first, with how long an app has been down", async () => {
    const fetched = show({
      results: [
        up("Plex"),
        up("Files", { warning: "Certificate expires in 5 days" }),
        down("Wiki", { downSince: NOW - HOUR - 12 * 60_000, reason: "Connection refused" }),
        down("Backups", { maintenance: true }),
        down("Photos", { status: 502 }),
      ],
      integrations: {
        lines: [
          line("down", "TrueNAS", "Pool tank is 93% full", { href: "/admin/integrations/truenas" }),
          line("stale", "Sonarr", "Can't reach it", { href: "/admin/integrations/sonarr" }),
          line("warn", "qBittorrent", "A torrent errored: Debian", { href: "/admin/integrations/qb" }),
        ],
        of: 9,
      },
    });
    await screen.findByText(/Connection refused/);
    expect(rows()).toEqual([
      "Needs fixing: Wiki, Down for 1h 12m · Connection refused",
      "Needs fixing: Photos, Down · HTTP 502",
      "Needs fixing: TrueNAS, Pool tank is 93% full",
      "Needs a look: Sonarr, Can't reach it",
      "Needs a look: Files, Certificate expires in 5 days",
      "Needs a look: qBittorrent, A torrent errored: Debian",
    ]);
    expect(screen.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/status/Wiki",
      "/status/Photos",
      "/admin/integrations/truenas",
      "/admin/integrations/sonarr",
      "/status/Files",
      "/admin/integrations/qb",
    ]);
    expect(screen.getByRole("heading", { name: "Needs a look" })).toBeTruthy();
    // The page's own asking, and no other.
    expect(fetched).toHaveBeenCalledTimes(1);
  });

  it("puts a service's own alert ahead of an app that's down, and says how much more is wrong", async () => {
    show({
      results: [down("Wiki"), down("Photos")],
      integrations: {
        lines: [line("down", "TrueNAS", "Pool tank is DEGRADED", { pressing: true, more: 2 }), line("down", "Sonarr", "Can't reach it")],
      },
    });
    await screen.findByText("Wiki");
    expect(rows()).toEqual(["Needs fixing: TrueNAS, Pool tank is DEGRADED, and 2 more", "Needs fixing: Wiki, Down", "Needs fixing: Photos, Down", "Needs fixing: Sonarr, Can't reach it"]);
  });

  it("tells anyone but an admin in the household's words, with no link to an integration", async () => {
    show({
      who: "member",
      results: [down("Wiki", { downSince: NOW - 5 * 60_000, reason: "Connection refused" }), down("Photos", { status: 502 })],
      integrations: { lines: [line("down", "Shows", "CtrlCenter can’t reach it")] },
    });
    await screen.findByText(/Down for 5m/);
    expect(rows()).toEqual(["Needs an admin: Wiki, Down for 5m · Unreachable", "Needs an admin: Photos, Down", "Needs an admin: Shows, CtrlCenter can’t reach it"]);
    const shows = screen.getAllByRole("listitem")[2];
    expect(within(shows).queryByRole("link")).toBeNull();
    // What can be pressed ends in an arrow, and this doesn't (#1490).
    expect(screen.getAllByRole("listitem").map((li) => li.querySelector("a svg:last-child") !== null)).toEqual([true, true, false]);
    expect(card()).toContain("An admin can see more about these.");
  });

  it("has 8, and counts the rest where they're all listed", async () => {
    const eight = Array.from({ length: 8 }, (_, i) => line("down", `Service ${i}`, "Can't reach it", { href: `/admin/integrations/${i}` }));
    const more = () => {
      const el = screen.getByText(/^\d+ more|^Show all/);
      return [text(el), el.getAttribute("href")];
    };
    // Integrations alone, and both kinds.
    show({ integrations: { lines: eight, beyond: 3, of: 20 } });
    expect(rows()).toHaveLength(8);
    expect(more()).toEqual(["3 more integrations", "/admin/integrations?show=problems"]);
    document.body.innerHTML = "";
    show({ results: [down("Wiki"), up("Files", { warning: "Certificate expires in 5 days" })], integrations: { lines: eight, beyond: 3, of: 20 } });
    await screen.findByText("Wiki");
    expect(rows()).toHaveLength(8);
    expect(more()).toEqual(["Show all 13", "/admin"]);
    document.body.innerHTML = "";
    // Apps alone are on the Status page, for anyone.
    show({ who: "visitor", results: Array.from({ length: 10 }, (_, i) => down(`App ${i}`)), integrations: { of: 0 } });
    await screen.findByText("App 0");
    expect(more()).toEqual(["2 more apps", "/status"]);
    document.body.innerHTML = "";
    // No page lists the integrations for anyone else.
    show({ who: "visitor", integrations: { lines: eight, beyond: 1, of: 9 } });
    expect(more()).toEqual(["1 more, each on its own card", null]);
  });

  it("says in a line that nothing does", async () => {
    show({ results: [up("Plex"), up("Wiki"), down("Backups", { maintenance: true })], integrations: { of: 1 } });
    await screen.findByText(/Nothing needs a look/);
    expect(card()).toBe("Nothing needs a look · 3 apps, 1 integration, 1 under maintenance");
    expect(rows()).toEqual([]);
  });

  it("doesn't say so until it knows", async () => {
    // Before the first answer, with the integrations all fine.
    show({ answer: () => new Promise(() => {}) });
    expect(card()).toBe("Checking services…");
    document.body.innerHTML = "";
    // One of them still being read.
    show({ integrations: { waiting: true } });
    expect(card()).toBe("Checking services…");
    document.body.innerHTML = "";
    // No answer from the checks.
    show({ answer: async () => new Response(null, { status: 503 }) });
    await screen.findByText("Can’t check the apps right now");
    expect(card()).toBe("Can’t check the apps right now");
    document.body.innerHTML = "";
    // An app nothing has checked yet, alone and beside others.
    show({ results: [up("Wiki", { pending: true, up: false })], integrations: { of: 0 } });
    await screen.findByText("Waiting for its first check");
    document.body.innerHTML = "";
    show({ results: [up("Plex"), up("Wiki", { pending: true, up: false })], integrations: { of: 0 } });
    await screen.findByText(/Nothing needs a look/);
    expect(card()).toBe("Nothing needs a look · 1 app1 app is waiting for its first check");
  });

  it("keeps the lines it has while the checks don't answer, and says so", async () => {
    show({ answer: async () => new Response(null, { status: 503 }), integrations: { lines: [line("down", "Sonarr", "Can't reach it")] } });
    await screen.findByText("Can’t check the apps right now");
    expect(rows()).toEqual(["Needs fixing: Sonarr, Can't reach it"]);
  });

  it("has an incident the admin announced, rather than say nothing needs a look", async () => {
    show({ results: [up("Plex")], incident: "The internet is slow" });
    await waitFor(() => expect(rows()).toEqual(["Needs a look: The internet is slow, Incident in progress"]));
    expect(screen.getByRole("link").getAttribute("href")).toBe("/status");
  });
});
