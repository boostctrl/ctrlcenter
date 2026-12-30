import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { JellyfinDetail as JellyfinDetailData, JellyfinSession } from "@/lib/services/jellyfin";
import JellyfinDetail from "./JellyfinDetail";

// Jellyfin's page (#545): the list holds the first few streams, the count
// is every one, and what isn't listed is said (#659).
const session = (i: number): JellyfinSession => ({
  user: `User ${i}`,
  title: `Film ${i}`,
  playback: "direct",
  paused: false,
  progress: 40,
  player: "Web",
  remote: false,
});
const data = (streams: number, listed: number): JellyfinDetailData => ({
  version: "10.10.7",
  server: "",
  serverName: "media-box",
  latest: "10.10.7",
  updateAvailable: false,
  streamCount: streams,
  transcodeCount: 0,
  sessions: Array.from({ length: listed }, (_, i) => session(i)),
  libraries: [],
  recent: [],
  failedTasks: [],
});

describe("JellyfinDetail", () => {
  it("says how many streams aren't listed", () => {
    render(<JellyfinDetail id="jellyfin" data={data(9, 6)} />);
    const playing = screen.getByRole("region", { name: /Now playing/ });
    expect(within(playing).getAllByRole("listitem")).toHaveLength(6);
    expect(within(playing).getByText("3 more not listed.")).toBeTruthy();
    expect(within(playing).getByText("9")).toBeTruthy();
  });

  // #1495: it was "Direct Play", and everything played direct.
  it("doesn't say how a stream plays when Jellyfin doesn't", () => {
    const { playback: _, ...quiet } = session(1);
    render(<JellyfinDetail id="jellyfin" data={{ ...data(2, 1), sessions: [quiet, session(2)], unsaid: 1 }} />);
    expect(screen.getAllByText("Direct Play")).toHaveLength(1);
    expect(screen.getByText("1 unknown")).toBeTruthy();
    expect(screen.queryByText("Everything plays direct")).toBeNull();
  });

  it("says nothing more when every stream is listed", () => {
    render(<JellyfinDetail id="jellyfin" data={data(2, 2)} />);
    expect(screen.queryByText(/more not listed/)).toBeNull();
  });
});
