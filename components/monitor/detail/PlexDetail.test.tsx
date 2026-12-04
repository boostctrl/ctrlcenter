import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import type { PlexDetail as PlexDetailData } from "@/lib/services/plex";
import PlexDetail from "./PlexDetail";

// Plex's page (#664): who's watching, what was added with its artwork
// through CtrlCenter, the libraries, and the update waiting.
const data: PlexDetailData = {
  version: "1.41.3.9314",
  server: "abc",
  serverName: "plex-box",
  latest: "1.41.4.9463",
  updateAvailable: true,
  streamCount: 8,
  transcodeCount: 1,
  sessions: Array.from({ length: 6 }, (_, i) => ({
    user: `User ${i}`,
    title: `Film ${i}`,
    playback: i === 0 ? ("transcode" as const) : ("direct" as const),
    paused: false,
    progress: 40,
    player: "Plex Web",
    remote: false,
  })),
  libraries: [{ name: "TV Shows", kind: "show", count: 211 }],
  recent: [{ id: "1190", title: "Severance · S02E10 · Cold Harbor", kind: "episode", at: null, image: "/library/metadata/1180/thumb/1733400000" }],
};

describe("PlexDetail", () => {
  it("shows the streams, the update waiting, the libraries and what was added", () => {
    const { container } = render(<PlexDetail id="plex" data={data} />);
    expect(screen.getByText("1.41.4.9463 is waiting")).toBeTruthy();
    const playing = screen.getByRole("region", { name: /Now playing/ });
    expect(within(playing).getByText("2 more not listed.")).toBeTruthy();
    expect(screen.getByText("211 shows")).toBeTruthy();
    const added = screen.getByRole("region", { name: /Recently added/ });
    within(added).getByText(/^Episode/);
    const img = container.querySelector(`img[src*="/api/monitor/plex/image"]`);
    expect(img?.getAttribute("src")).toBe(`/api/monitor/plex/image?integration=plex&path=${encodeURIComponent("/library/metadata/1180/thumb/1733400000")}`);
  });
});
