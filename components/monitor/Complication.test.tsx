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

  it("doesn't say it of a red tile, whose dot is red", () => {
    const { container } = render(<Complication label="Sonarr" state="live" warn alert center="14" caption="this week" lines={["1 error"]} />);
    expect(container.textContent).not.toContain("Worth a look");
    expect(container.querySelector(".bg-status-down")).not.toBeNull();
    expect(container.querySelector(".bg-status-warning-mark")).toBeNull();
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

  it("wraps a badge's caption at its spaces, within the badge", () => {
    render(<Complication label="Speedtest Tracker" state="live" center="912" caption="Mbps download" lines={["Upload 88 Mbps"]} />);
    const caption = screen.getByText("Mbps download");
    expect(caption.className).not.toMatch(/\btruncate\b/);
    expect(caption.className).toContain("line-clamp-2");
    expect(caption.className).toContain("max-w-full");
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
    expect(container.querySelector(".text-status-down")).toBeNull();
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
