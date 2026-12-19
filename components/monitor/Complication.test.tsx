import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import Complication from "./Complication";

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
    expect(screen.getByRole("link").textContent).toBe("Sonarr· StaleSeverance14this week");
  });

  // #804: amber, and said in words as stale is; red says it first.
  it("says when its trouble is worth a look", () => {
    const { container } = render(<Complication label="Sonarr" state="live" warn center="14" caption="this week" lines={["1 warning"]} />);
    expect(container.textContent).toBe("Sonarr· Worth a look1 warning14this week");
    expect(container.querySelector(".bg-status-warning-mark")).not.toBeNull();
  });

  // #1173: "SEEDBOX DELUGE …" beside "· Worth a look" on a phone, with
  // no way to read the rest.
  it("lets the state word wrap under a long name, and keeps the name whole in a tooltip", () => {
    const name = "Seedbox Deluge in the garage";
    const { container } = render(<Complication label={name} state="live" warn center="2" caption="downloading" lines={["1 errored torrent"]} />);
    expect(screen.getByText(name).getAttribute("title")).toBe(name);
    expect(container.querySelector(".flex-wrap")?.textContent).toBe(`${name}· Worth a look`);
  });

  // #1173: a red tile had only its dot to say so.
  it("says a red tile needs fixing, and not that it's worth a look", () => {
    const { container } = render(<Complication label="Sonarr" state="live" warn alert center="14" caption="this week" lines={["1 error"]} />);
    expect(container.textContent).not.toContain("Worth a look");
    expect(container.textContent).toBe("Sonarr· Needs fixing1 error14this week");
    expect(container.querySelector(".bg-status-down")).not.toBeNull();
    expect(container.querySelector(".bg-status-warning-mark")).toBeNull();
  });

  // #1168: the ring read as an unlabelled image.
  it("hides the ring's drawing, and keeps its number and caption", () => {
    const { container } = render(<Complication label="Plex" state="live" center="2" caption="streams" ring={0.5} lines={["Direct play"]} />);
    expect(container.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
    expect(container.textContent).toContain("2streams");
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

  it("wraps a badge's caption at its spaces, within the badge", () => {
    render(<Complication label="Speedtest Tracker" state="live" center="912" caption="Mbps download" lines={["Upload 88 Mbps"]} />);
    const caption = screen.getByText("Mbps download");
    expect(caption.className).not.toMatch(/\btruncate\b/);
    expect(caption.className).toContain("line-clamp-2");
    expect(caption.className).toContain("max-w-full");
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
    const key = screen.getByRole("list", { name: "Requests" });
    expect([...key.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["3 waiting", "12 available"]);
  });

  // #878: on the Integrations page a shorter card's Open and Configure sat
  // higher than its neighbour's, over an empty strip.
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
    expect(screen.getByText("· Needs fixing")).not.toBeNull();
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

  it("still keeps a live tile's lines to their room", () => {
    render(<Complication label="Sonarr" state="live" center="14" caption="this week" lines={["Severance"]} />);
    expect(screen.getByText("Severance").className).toMatch(/\bsm:truncate\b/);
  });
});
