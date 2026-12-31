import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { renderToString } from "react-dom/server";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TORRENT_SORT_COOKIE } from "@/lib/torrent-sort";
import type { QbittorrentDetail as QbittorrentDetailData, QbittorrentTorrent } from "@/lib/services/qbittorrent";
import { MonitorIntegrationContext, MonitorLabelContext } from "../actions";
import QbittorrentDetail from "./QbittorrentDetail";

// qBittorrent's page (#513), as a phone shows it (#870).

const torrent = (name: string, over: Partial<QbittorrentTorrent> = {}): QbittorrentTorrent => ({
  hash: name.padEnd(40, "0").replace(/[^0-9a-f]/g, "a").slice(0, 40),
  name,
  state: "downloading",
  progress: 0.4,
  ratio: 0,
  downSpeed: 0,
  upSpeed: 0,
  size: 1e9,
  eta: null,
  category: "",
  tracker: "",
  seeds: 0,
  peers: 0,
  addedAt: null,
  ...over,
});

const data: QbittorrentDetailData = {
  downSpeed: 0,
  upSpeed: 0,
  counts: { total: 4, downloading: 2, seeding: 0, paused: 0, errored: 1, stalled: 1, active: 2 },
  session: { sessionDown: 0, sessionUp: 0, allTimeDown: 0, allTimeUp: 0, ratio: null, freeSpace: null, connection: "connected" },
  torrents: [
    torrent("Dune.Part.Two.2024.2160p.UHD.BluRay"),
    torrent("Severance.S02E07.1080p"),
    torrent("The.Long.Chronicles.S01", { state: "stalled" }),
    torrent("linuxmint-22.1-cinnamon-64bit.iso", { state: "error" }),
  ],
  states: { downloading: 2, stalled: 1, error: 1 },
  categories: [{ name: "", size: 4e9 }],
};

const mount = (actionsAllowed = true) =>
  render(
    <MonitorIntegrationContext.Provider value="qbittorrent">
      <MonitorLabelContext.Provider value="Seedbox">
        <QbittorrentDetail data={data} actionsAllowed={actionsAllowed} />
      </MonitorLabelContext.Provider>
    </MonitorIntegrationContext.Provider>
  );

describe("QbittorrentDetail on a phone (#870)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("calls errored torrents amber, and says so first", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount();
    // The stat, not the list's heading.
    const count = screen.getAllByText("Torrents").find((el) => el.tagName === "SPAN")!.parentElement!;
    // Amber as the deck and the Overview call it, not red.
    expect(count.querySelector(".text-status-warning")).not.toBeNull();
    expect(count.querySelector(".text-status-down")).toBeNull();
    expect(count.textContent).toContain("1 errored · 1 stalled · 2 downloading · 0 seeding");
  });

  it("breaks a long name between its parts", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount();
    const name = screen.getByTitle("Dune.Part.Two.2024.2160p.UHD.BluRay");
    expect(name.textContent).toBe("Dune.Part.Two.2024.2160p.UHD.BluRay");
    expect(name.querySelectorAll("wbr")).toHaveLength(6);
  });

  it("puts a row's buttons under its bar when there isn't room for both", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount();
    const recheck = screen.getByRole("button", { name: "Recheck linuxmint-22.1-cinnamon-64bit.iso" });
    expect(recheck.className).toContain("min-h-11");
    const below = recheck.closest("span")!.parentElement!;
    expect(below.className).toContain("flex-wrap");
  });
});

// #869: a recheck qBittorrent refused read "HTTP 404" under the list's
// heading, unannounced, and the focus fell to the page.
describe("a refused action", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("says in its row what didn't happen, to a screen reader too, and keeps the focus there", async () => {
    const user = userEvent.setup();
    let answer: (r: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        url === "/api/monitor/action" ? new Promise<Response>((r) => (answer = r)) : Promise.resolve(Response.json({}))
      )
    );
    mount();
    const recheck = screen.getByRole("button", { name: "Recheck linuxmint-22.1-cinnamon-64bit.iso" });
    await user.click(recheck);
    // Under way: marked so, and still holding the focus.
    expect(recheck.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(recheck);
    answer(Response.json({ error: "HTTP 404" }, { status: 502 }));
    const row = recheck.closest("li")!;
    const alert = await within(row).findByRole("alert");
    expect(alert.textContent).toBe("Seedbox didn't recheck linuxmint-22.1-cinnamon-64bit.iso: it's no longer there (404)");
    await waitFor(() => expect(recheck.getAttribute("aria-disabled")).toBeNull());
    expect(document.activeElement).toBe(recheck);
  });
});

// #1138: one that worked only changed the row's pill, and a torrent deleted
// was gone without a word.
describe("an action that worked", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is said in its row, over the list, and to a screen reader", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
    mount();
    const pause = screen.getByRole("button", { name: "Pause Severance.S02E07.1080p" });
    await user.click(pause);
    expect(await within(pause.closest("li")!).findByText(/^Paused/)).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Paused Severance.S02E07.1080p");
    expect(screen.getAllByText("Paused Severance.S02E07.1080p")).toHaveLength(2);
  });

  it("keeps its row on show, and the keyboard on its button, as it moves down a long list", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
    const many = Array.from({ length: 30 }, (_, i) => torrent(`file-${i}`, { hash: `h${i}`, downSpeed: 100 - i }));
    const page = (torrents: QbittorrentTorrent[]) => (
      <MonitorIntegrationContext.Provider value="qbittorrent">
        <QbittorrentDetail data={{ ...data, torrents }} actionsAllowed />
      </MonitorIntegrationContext.Provider>
    );
    const { rerender } = render(page(many));
    await user.click(screen.getByRole("button", { name: "Pause file-0" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Paused file-0"));
    rerender(page([{ ...many[0], state: "paused", downSpeed: 0 }, ...many.slice(1)]));
    const resume = screen.getByRole("button", { name: "Resume file-0" });
    expect(resume.closest("li")!.textContent).toContain("Paused · ");
    expect(document.activeElement).toBe(resume);
  });

  // The media persona (#1402): paused on a phone, it went to the foot of the
  // list, out of sight, and another's Delete was where its Pause had been.
  it("leaves its row where it was while that says what was done, then puts it in its place", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
      const three = ["a", "b", "c"].map((n, i) => torrent(n, { hash: n, progress: 0.9 - i / 10 }));
      const page = (torrents: QbittorrentTorrent[]) => (
        <MonitorIntegrationContext.Provider value="qbittorrent">
          <QbittorrentDetail data={{ ...data, torrents }} actionsAllowed />
        </MonitorIntegrationContext.Provider>
      );
      const order = () => screen.getAllByRole("button", { name: /^(Pause|Resume) / }).map((b) => b.getAttribute("aria-label"));
      const { rerender } = render(page(three));
      await user.click(screen.getByRole("button", { name: "Pause a" }));
      await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Paused a"));
      rerender(page([{ ...three[0], state: "paused" }, three[1], three[2]]));
      expect(order()).toEqual(["Resume a", "Pause b", "Pause c"]);
      // Neither the pointer nor the keyboard is in the list any more.
      await user.hover(document.body);
      act(() => (document.activeElement as HTMLElement).blur());
      await act(async () => void vi.advanceTimersByTime(9000));
      expect(order()).toEqual(["Pause b", "Pause c", "Resume a"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("is said over the list once its torrent has gone from it", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true })));
    const page = (d: QbittorrentDetailData) => <QbittorrentDetail data={d} actionsAllowed />;
    const { rerender } = render(page(data));
    await user.click(screen.getByRole("button", { name: "Delete Severance.S02E07.1080p" }));
    await user.click(screen.getByRole("button", { name: "Remove torrent, keep files" }));
    rerender(page({ ...data, torrents: data.torrents.filter((t) => t.name !== "Severance.S02E07.1080p") }));
    expect(await screen.findAllByText("Removed Severance.S02E07.1080p")).toHaveLength(2);
  });
});

// #988: read-only, the page said nothing of where its actions are turned on.
describe("QbittorrentDetail with actions off", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("links to the switch that turns them on, by its name", () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount(false);
    expect(screen.queryByRole("button", { name: /^Pause/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Allow actions from the dashboard" }).getAttribute("href")).toBe(
      "/admin/integrations?edit=qbittorrent&section=dashboard"
    );
  });
});

// #1475: a failing one was a screen under the charts, and the order picked was
// forgotten on a reload.
describe("QbittorrentDetail's order", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    // The order's cookie is these pages' alone.
    window.history.pushState(null, "", "/admin/integrations/qbittorrent");
  });
  const forget = () => (document.cookie = `${TORRENT_SORT_COOKIE}=; Path=/admin/integrations; Max-Age=0`);
  afterEach(() => {
    vi.unstubAllGlobals();
    forget();
    window.history.pushState(null, "", "/");
  });
  const states = () => within(screen.getByRole("heading", { name: /^Torrents/ }).closest("section")!).getAllByRole("listitem").map((li) => li.querySelector("[title]")!.getAttribute("title"));
  // As the keyboard meets them, whatever the stylesheet does.
  const sections = () => screen.getAllByRole("heading").map((h) => h.textContent!.replace(/\d+$/, "")).filter((h) => ["Torrents", "By state"].includes(h));
  const well = { ...data, counts: { ...data.counts, errored: 0, stalled: 0 } };

  it("puts the torrents before the charts when one has failed as the page opens, for the keyboard too", () => {
    const { unmount } = mount();
    expect(sections()).toEqual(["Torrents", "By state"]);
    unmount();
    render(<QbittorrentDetail data={well} actionsAllowed />);
    expect(sections()).toEqual(["By state", "Torrents"]);
  });

  it("puts them first on a phone, whatever's wrong", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width: 47"), addEventListener() {}, removeEventListener() {} }));
    render(<QbittorrentDetail data={well} actionsAllowed />);
    expect(sections()).toEqual(["Torrents", "By state"]);
  });

  it("keeps the order picked, on the next visit, and opens in the one the server read", async () => {
    const { unmount } = mount();
    expect(states()[0]).toBe("linuxmint-22.1-cinnamon-64bit.iso");
    await userEvent.setup().click(screen.getByRole("button", { name: "Name" }));
    expect(states()[0]).toBe("Dune.Part.Two.2024.2160p.UHD.BluRay");
    unmount();
    mount();
    expect(screen.getByRole("button", { name: "Name" }).getAttribute("aria-pressed")).toBe("true");
    expect(states()[0]).toBe("Dune.Part.Two.2024.2160p.UHD.BluRay");
    // From the first paint: it stood by status until the script had run.
    forget();
    const html = renderToString(<QbittorrentDetail data={data} sort="name" actionsAllowed={false} />);
    expect(html.indexOf('title="Dune.Part')).toBeLessThan(html.indexOf('title="linuxmint'));
  });

  // Its try-out: "413" in the ring's middle, and parts that made 200.
  it("counts every torrent, and says how many of them it lists", () => {
    const many = Array.from({ length: 30 }, (_, i) => torrent(`t${i}`));
    render(
      <QbittorrentDetail
        data={{ ...data, counts: { ...data.counts, total: 413 }, torrents: many, states: { seeding: 365, stalled: 46, error: 2 }, categories: [{ name: "tv", size: 3 * 1024 ** 4 }, { name: "", size: 1024 ** 4 }] }}
        actionsAllowed={false}
      />
    );
    expect(screen.getByRole("img", { name: "Torrents by state: Seeding 365, Stalled 46, Error 2" }).textContent).toContain("413");
    expect(screen.getByRole("img", { name: "Size by category: tv 3.0 TiB, No category 1.0 TiB" }).textContent).toContain("4.0 TiB");
    expect(screen.getByRole("heading", { name: "Torrents" }).parentElement!.textContent).toBe("Torrents413");
    screen.getByRole("button", { name: "Show 30 of 413" });
  });
});

// #1087: each sort was a Tab stop of its own, with no arrow keys.
describe("QbittorrentDetail's sort", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is one Tab stop, on the sort in use, and the arrows move between them", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    mount();
    const row = screen.getByRole("group", { name: "Sort torrents" });
    const stops = () => within(row).getAllByRole("button").filter((b) => b.tabIndex === 0).map((b) => b.textContent);
    expect(stops()).toEqual(["Status"]);
    within(row).getByRole("button", { name: "Status" }).focus();
    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(document.activeElement).toBe(within(row).getByRole("button", { name: "Name" }));
    // Moving doesn't sort; Enter does.
    expect(within(row).getByRole("button", { name: "Status" }).getAttribute("aria-pressed")).toBe("true");
    await user.keyboard("{Enter}");
    expect(within(row).getByRole("button", { name: "Name" }).getAttribute("aria-pressed")).toBe("true");
    expect(stops()).toEqual(["Name"]);
    await user.keyboard("{End}");
    expect(document.activeElement).toBe(within(row).getByRole("button", { name: "Progress" }));
    await user.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(within(row).getByRole("button", { name: "Status" }));
  });

  it("leads with the VPN's port when it isn't on it (#802), and the way to the VPN", () => {
    const vpnPort = { id: "vpn", says: "The VPN forwards 51413, and qBittorrent listens on 6881.", fix: "Set it to 51413." };
    const { rerender } = render(<QbittorrentDetail data={data} vpnPort={vpnPort} actionsAllowed />);
    const notice = screen.getByRole("region", { name: "Forwarded port" });
    expect(notice.textContent).toContain(`${vpnPort.says}${vpnPort.fix} See the VPN`);
    expect(within(notice).getByRole("link", { name: "See the VPN" }).getAttribute("href")).toBe("/admin/integrations/vpn");
    rerender(<QbittorrentDetail data={data} actionsAllowed />);
    expect(screen.queryByRole("region", { name: "Forwarded port" })).toBeNull();
  });
});
