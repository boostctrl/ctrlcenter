import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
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
  });
});


// #878, #936: Library's "grabbed or imported this week" was cut short at a
// desktop's width, four totals across.
describe("the deck's totals", () => {
  it("let a total's second line run to two lines at any width", () => {
    const sonarr = { ...offline(1), id: "sonarr", label: "Sonarr", error: null, data: { upcoming: [], recent: [], health: [] } } as unknown as MonitorEntry;
    render(<CommandDeck snapshot={[sonarr]} now={0} />);
    const sub = screen.getByText("grabbed or imported this week");
    expect(sub.className).toContain("line-clamp-2");
    expect(sub.className).not.toMatch(/\btruncate\b/);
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
    expect(screen.getByText("2 TrueNAS alerts")).toBeTruthy();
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
          { label: "Queries today", value: "500", number: 500 },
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
    expect(total.getAttribute("rel")).toBe("noopener noreferrer");
  });
});
