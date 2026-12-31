import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import type { MonitorEntry } from "@/lib/monitor";
import Complication from "./Complication";
import { tileContent } from "./glances";

// A Monitor tile, as a screen reader meets it (#518): the service's name
// before its numbers, and a stale read said in words, not only by the
// dot's color.
const tile = (state: "live" | "stale") =>
  render(<Complication label="Sonarr" state={state} href="/admin/integrations/sonarr" center="14" caption="this week" lines={["Severance"]} />);

describe("Complication", () => {
  it("reads the service's name first", () => {
    tile("live");
    const link = screen.getByRole("link");
    expect(link.textContent).toBe("SonarrSeverance14this week");
  });

  it("says when it's showing stale data", () => {
    tile("stale");
    expect(screen.getByRole("link").textContent).toBe("Sonarr · StaleSeverance14this week");
  });

  // #804: amber, and said in words as stale is; red says it first.
  it("says when its trouble is worth a look", () => {
    const { container } = render(<Complication label="Sonarr" state="live" warn center="14" caption="this week" lines={["1 warning"]} />);
    expect(container.textContent).toBe("Sonarr · Worth a look1 warning14this week");
    expect(container.querySelector(".bg-status-warning-mark")).not.toBeNull();
  });

  // #1173: "SEEDBOX DELUGE …" beside "· Worth a look" on a phone; #1187:
  // the rest was in a tooltip, which a touch screen never shows.
  it("lets the state word wrap under a long name, and shows the name whole", () => {
    const name = "Seedbox Deluge in the garage";
    const { container } = render(<Complication label={name} state="live" warn center="2" caption="downloading" lines={["1 errored torrent"]} />);
    expect(screen.getByText(name).className).not.toMatch(/\btruncate\b|line-clamp/);
    expect(container.querySelector(".flex-wrap")?.textContent).toBe(`${name} · Worth a look`);
  });

  // #1173: a red tile had only its dot to say so.
  it("says a red tile needs fixing, and not that it's worth a look", () => {
    const { container } = render(<Complication label="Sonarr" state="live" warn alert center="14" caption="this week" lines={["1 error"]} />);
    expect(container.textContent).not.toContain("Worth a look");
    expect(container.textContent).toBe("Sonarr · Needs fixing1 error14this week");
    expect(container.querySelector(".bg-status-down")).not.toBeNull();
    expect(container.querySelector(".bg-status-warning-mark")).toBeNull();
  });

  // #1168: the ring read as an unlabelled image.
  it("hides the ring's drawing, and keeps its number and caption", () => {
    const { container } = render(<Complication label="Plex" state="live" center="2" caption="streams" ring={0.5} lines={["Direct play"]} />);
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.textContent).toContain("2streams");
  });

  // #1173: nothing said what the arc of a ring around "3 streams" was.
  it("keys what the ring's arc is to its color, after its lines", () => {
    const at = (over: object) => render(<Complication label="Plex" state="live" center="3" caption="streams" ring={1 / 3} arc="1 of 3 transcoding" lines={["Severance"]} {...over} />).container;
    const key = (c: HTMLElement) => [...c.querySelectorAll("span")].find((x) => x.textContent === "1 of 3 transcoding" && x.querySelector("[aria-hidden]"))!;
    const plain = at({});
    expect(plain.textContent).toBe("PlexSeverance1 of 3 transcoding3streams");
    expect(key(plain).firstElementChild!.className).toContain("bg-[var(--accent-from)]");
    expect(key(at({ alert: true })).firstElementChild!.className).toContain("bg-status-down");
    // Red for something else leaves the ring, and its key, the accent.
    expect(key(at({ alert: true, calm: true })).firstElementChild!.className).toContain("bg-[var(--accent-from)]");
    expect(key(at({ state: "stale" })).firstElementChild!.className).toContain("bg-status-warning");
    // Alone, it's the tile's headline.
    expect(key(at({ lines: [] })).className).toContain("font-semibold");
    expect(key(plain).className).not.toContain("font-semibold");
  });

  // #1355: Seerr's "3 waiting" was its number, and in its bar's key.
  it("leaves the count its headline has out of its bar's key, but for a screen reader", () => {
    const parts = [{ value: 3, tone: "pending" as const }, { value: 2, tone: "processing" as const }, { value: 40, tone: "available" as const }];
    const { container } = render(<Complication label="Seerr" state="live" center="3" caption="waiting" lines={["Dune: Part Two"]} visual={{ kind: "segments", parts, said: "pending" }} />);
    const key = [...container.querySelectorAll("[data-key] li")];
    expect(key.map((li) => li.textContent)).toEqual(["3 waiting", "2 processing", "40 available"]);
    expect(key.map((li) => li.querySelector(".sr-only")?.textContent ?? null)).toEqual(["3 ", null, null]);
  });

  // #1187: nothing said that the bars under Sonarr are days.
  it("names the days under their bars", () => {
    const { container } = render(<Complication label="Sonarr" state="live" center="3" caption="this week" lines={["Severance"]} visual={{ kind: "days", values: [0, 0, 1, 0, 0, 3, 1], days: ["Fri", "Sat", "Sun", "Mon", "Tue", "Wed", "Thu"] }} />);
    expect(container.textContent).toContain("FSSMTWT");
    // A screen reader had the week's total alone (#1355).
    expect(container.querySelector(".sr-only")!.textContent).toBe(" By day: 1 Sun, 3 Wed, 1 today. ");
  });

  // #870, #878, #936: "DOWNLOADIN" clipped in the ring, "MBPS DOWNLOAD"
  // run past its badge to the card's edge.
  it("sets a ring's caption under the ring, where it has the column's width", () => {
    const { container } = render(<Complication label="qBittorrent" state="live" center="2" caption="downloading" ring={0.6} lines={["↓ 17 MB/s"]} />);
    const caption = screen.getByText("downloading");
    expect(caption.className).not.toMatch(/\btruncate\b/);
    // Not in the ring's box with the figure and the arcs.
    expect(container.querySelector("svg")!.parentElement!.textContent).toBe("2");
  });

  // #824: a theme's large text would be cut by the 64px column, so the
  // figure and its caption hold their sizes there ("downloading" was cut).
  it("holds the sizes of a ring's and a badge's text at large text", () => {
    const { unmount } = render(<Complication label="qBittorrent" state="live" center="2" caption="downloading" ring={0.6} lines={["↓ 17 MB/s"]} />);
    expect(screen.getByText("downloading").closest(".type-hold")).not.toBeNull();
    expect(screen.getByText("2").closest(".type-hold")).not.toBeNull();
    // The name and the lines beside it follow the text's size.
    expect(screen.getByText("↓ 17 MB/s").closest(".type-hold")).toBeNull();
    unmount();
    render(<Complication label="Komga" state="live" center="412" caption="books" lines={["Series 412"]} />);
    expect(screen.getByText("412").closest(".type-hold")).not.toBeNull();
    expect(screen.getByText("books").closest(".type-hold")).not.toBeNull();
  });

  // #824: a wide font for numbers cut a badge's "58k" to "5…", while the
  // ring's figure beside it stayed in the text's font. Both sit in a box
  // of a set size, so both stay in the text's font.
  it("keeps a ring's and a badge's figure in the text's font, under a theme with a font for numbers", () => {
    const marked = (el: HTMLElement) => /(^|\s)(numbers|tabular-nums)(\s|$)/.test(el.className);
    const { unmount } = render(<Complication label="qBittorrent" state="live" center="2" caption="downloading" ring={0.6} lines={["↓ 17 MB/s"]} />);
    expect(marked(screen.getByText("2"))).toBe(false);
    unmount();
    render(<Complication label="Sonarr" state="live" center="58k" caption="episodes" lines={["Series 412"]} />);
    expect(marked(screen.getByText("58k"))).toBe(false);
  });

  // #1131: Komga's 6,318 books read "63…".
  it("sets a longer figure smaller, so the badge holds it whole", () => {
    const size = (center: string) => {
      const { unmount } = render(<Complication label="Komga" state="live" center={center} caption="books" lines={["Series 412"]} />);
      const cls = screen.getByText(center).className;
      unmount();
      return /\btext-(3xl|2xl|xl)\b/.exec(cls)?.[1];
    };
    expect(size("412")).toBe("3xl");
    expect(size("6318")).toBe("2xl");
    expect(size("12.5k")).toBe("xl");
  });

  it("wraps a badge's caption at its spaces, as wide as its longest word", () => {
    render(<Complication label="Speedtest Tracker" state="live" center="912" caption="Mbps download" lines={["Upload 88 Mbps"]} />);
    const caption = screen.getByText("Mbps download");
    expect(caption.className).not.toMatch(/\btruncate\b/);
    expect(caption.className).toContain("line-clamp-2");
    // At least the badge's width, and more only for a word a wide font makes
    // wider than that (#1267).
    expect(caption.className).toContain("w-min min-w-full");
  });

  it("widens for a figure too wide for it, rather than cut a digit (#1267)", () => {
    render(<Complication label="Immich" state="live" center="6318" caption="photos" lines={[]} />);
    const figure = screen.getByText("6318");
    expect(figure.className).not.toMatch(/\btruncate\b/);
    expect(figure.parentElement!.className).toContain("min-w-16");
  });

  // #1173: "MB/S DOWN" beside "Up 257 KB/s", in 7px capitals.
  it("keeps a caption's own case, at a size that can be read", () => {
    render(<Complication label="Glances" state="live" center="4.2" caption="MB/s down" ring={0.4} lines={["Up 257 KB/s"]} />);
    const caption = screen.getByText("MB/s down");
    expect(caption.className).not.toMatch(/\buppercase\b/);
    expect(caption.className).toContain("text-[10px]");
  });

  // #1173: nothing said which colour was waiting, processing or available.
  it("keys a split bar's colours in words", () => {
    const parts = [
      { value: 3, tone: "pending" as const },
      { value: 0, tone: "processing" as const },
      { value: 12, tone: "available" as const },
    ];
    render(<Complication label="Seerr" state="live" center="3" caption="waiting" lines={["Dune"]} visual={{ kind: "segments", parts }} />);
    const key = screen.getByRole("list");
    expect([...key.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["3 waiting", "12 available"]);
    // Its counts stay in a link's name: an admin's tile is one (the review).
    render(<Complication label="Seerr" href="/admin/integrations/seerr" state="live" center="3" caption="waiting" lines={["Dune"]} visual={{ kind: "segments", parts }} />);
    expect(screen.getByRole("link").textContent).toContain("12 available");
    expect(screen.getByRole("link").querySelector("[aria-label]")).toBeNull();
  });

  // #878: on the Integrations page a shorter card's Open and Configure sat
  // higher than its neighbour's, over an empty strip.
  // #1535: a visitor was told to fix it.
  it("says whose it is to whoever can't mend it", () => {
    const { container } = render(<Complication label="Sonarr" {...tileContent({ id: "sonarr", type: "sonarr", label: "Sonarr", configured: true, error: null, data: { upcoming: [], recent: [], health: [{ type: "error", message: "x" }] } } as unknown as MonitorEntry, 0, "public")} />);
    expect(container.textContent).toContain("Sonarr · Needs an admin");
  });
  it("fills its card's height when bare, so the card's buttons sit at its foot", () => {
    const { container } = render(<Complication bare label="Sonarr" state="live" center="14" caption="this week" lines={["Severance"]} />);
    expect((container.firstElementChild as HTMLElement).className).toMatch(/\bflex-1\b/);
  });

  // #916: a lighter integration reporting a problem kept a green dot; its
  // headline stays its own colour.
  it("draws a calm red tile's dot red, and leaves its number alone", () => {
    const { container } = render(<Complication label="Uptime Kuma" state="live" alert calm center="7" caption="up" lines={["1 monitor is down"]} />);
    expect(container.querySelector(".bg-status-down")).not.toBeNull();
    expect(screen.getByText("7").className).not.toContain("text-status-down");
    expect(screen.getByText("Needs fixing")).not.toBeNull();
  });

  // #916: "Use a status page's address, …/st…", with the rest only in a
  // tooltip a phone or the keyboard can't reach.
  it("says why it can't be reached whole, wrapped rather than cut", () => {
    const error = "Use a status page's address, …/status/<name>";
    render(<Complication bare label="Uptime Kuma" state="unreachable" alert center="!" caption="offline" lines={[error]} />);
    const line = screen.getByText(error);
    expect(line.className).not.toMatch(/\btruncate\b|line-clamp/);
    expect(line.className).toContain("[overflow-wrap:anywhere]");
  });

  // #916: signed out, eight tiles side by side were one run of text.
  it("is a group under its name where it's no link", () => {
    render(<Complication label="Uptime Kuma" state="live" alert calm center="7" caption="up" lines={["1 monitor is down"]} />);
    expect(screen.getByRole("group", { name: "Uptime Kuma" }).textContent).toContain("1 monitor is down");
  });

  it("is no group as a link, or framed bare by its card", () => {
    tile("live");
    expect(screen.queryByRole("group")).toBeNull();
    render(<Complication bare label="Sonarr" state="live" center="14" caption="this week" lines={["Severance"]} />);
    expect(screen.queryByRole("group")).toBeNull();
  });

  // #1355: nothing said what AdGuard Home's line was of.
  it("says what its line is of", () => {
    const { container } = render(<Complication label="AdGuard Home" state="live" center="13%" caption="blocked" lines={["51k queries"]} visual={{ kind: "spark", values: [1, 4, 2], said: "Queries, last 24 hours" }} />);
    expect(container.textContent).toContain("Queries, last 24 hours");
  });

  // #1419: the ring round 12% of a battery was the same purple as at 100%.
  it("draws a low battery's ring in amber, or in red where something's wrong", () => {
    const stroke = (over: object) => {
      const { container, unmount } = render(<Complication label="PeaNUT" state="live" center="12%" caption="battery" ring={0.12} lines={["Load 8%"]} {...over} />);
      const arc = container.querySelector(".chart-motion")!.getAttribute("class")!;
      unmount();
      return /stroke-(status-\w+|\[[^\]]+\])/.exec(arc)![1];
    };
    expect(stroke({})).toBe("[var(--accent-from)]");
    expect(stroke({ low: true })).toBe("status-warning");
    expect(stroke({ low: true, alert: true, calm: true })).toBe("status-down");
    expect(stroke({ alert: true, calm: true })).toBe("[var(--accent-from)]");
  });

  // #1419: a UPS that doesn't report its battery had a green dot over a dash.
  it("has no green dot for one that doesn't say what its headline is", () => {
    const dot = (over: object) => {
      const { container, unmount } = render(<Complication label="PeaNUT" state="live" center="–" caption="battery" lines={["Load 8%"]} {...over} />);
      const cls = container.querySelector(".rounded-full")!.className;
      unmount();
      return cls;
    };
    expect(dot({})).toContain("bg-status-up");
    expect(dot({ unsure: true })).toContain("bg-fg/25");
    expect(dot({ unsure: true, alert: true })).toContain("bg-status-down");
  });

  it("still keeps a live tile's lines to their room", () => {
    render(<Complication label="Sonarr" state="live" center="14" caption="this week" lines={["Severance"]} />);
    expect(screen.getByText("Severance").className).toMatch(/\boff-small:not-pointer-coarse:truncate\b/);
    // A finger can't ask for the rest (#1355).
    expect(screen.getByText("Severance").className).toMatch(/\boff-small:pointer-coarse:line-clamp-2\b/);
  });
});
