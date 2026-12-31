import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import type { TautulliDetail as TautulliDetailData } from "@/lib/services/tautulli";
import TautulliDetail from "./TautulliDetail";

const session = (title: string, over: Partial<TautulliDetailData["sessions"][number]> = {}): TautulliDetailData["sessions"][number] => ({
  user: "Ana",
  title,
  state: "playing",
  playback: "direct",
  method: "direct-play",
  progress: 40,
  quality: "",
  player: "TV",
  remote: false,
  ...over,
});
const data = (over: Partial<TautulliDetailData>): TautulliDetailData => ({
  streamCount: 0,
  transcodeCount: 0,
  totalBandwidthKbps: null,
  sessions: [],
  history: [],
  stats: { playsByDay: [], topUsers: [], libraries: [], platforms: [] },
  ...over,
});

beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 500 }))));
afterEach(() => vi.unstubAllGlobals());

const bandwidth = () => screen.getAllByText("Bandwidth")[0].parentElement!.textContent;

// #802: the tile said 42.5 Mbps "across every stream" beside a row that had
// none, and the figure under it was rounded another way.
describe("TautulliDetail", () => {
  it("gives the streams' bandwidth in the words of their rows, and what it doesn't know", () => {
    const sessions = [session("Dune", { details: { kbps: 31_000 } }), session("Heat", { remote: true, details: { kbps: 11_500 } }), session("Arrival")];
    const { unmount } = render(<TautulliDetail data={data({ streamCount: 3, totalBandwidthKbps: 42_500, bandwidth: { kbps: 42_500, streams: 2, away: 11_500 }, sessions })} />);
    expect(bandwidth()).toBe("Bandwidth43Mbps12 Mbps outside home · 1 unknown");
    const row = (title: string) => screen.getByText(title).closest("li")!.textContent;
    expect(row("Dune")).toContain("31\u00a0Mbps");
    expect(row("Arrival")).toContain("Bandwidth unknown");
    unmount();
    // Tautulli's own total, where no stream says.
    render(<TautulliDetail data={data({ streamCount: 1, totalBandwidthKbps: 8_400, sessions: [session("Dune")] })} />);
    expect(bandwidth()).toBe("Bandwidth8.4MbpsAcross every stream");
    expect(screen.queryByText("Bandwidth unknown")).toBeNull();
  });

  it("lists the first of many, and the rest on asking", () => {
    render(<TautulliDetail data={data({ streamCount: 60, sessions: Array.from({ length: 50 }, (_, i) => session(`Film ${i + 1}`)) })} />);
    const playing = screen.getByRole("region", { name: /Now playing/ });
    expect(within(playing).getAllByRole("listitem")).toHaveLength(8);
    fireEvent.click(within(playing).getByRole("button", { name: "Show 50 of 60" }));
    expect(within(playing).getAllByRole("listitem")).toHaveLength(50);
    within(playing).getByText("10 more not listed.");
  });
});
