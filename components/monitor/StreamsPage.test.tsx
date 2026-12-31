import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import StreamsPage, { unreadSaid } from "./StreamsPage";
import type { StreamDetails } from "@/lib/stream-details";
import type { StreamsView } from "@/lib/streams";

// #1116: Emby, a lighter integration, says what it plays and not to whom,
// so its streams are listed by title alone, first, and said to be.
const view = (over: Partial<StreamsView>): StreamsView => ({ streams: [], total: 0, transcoding: 0, unsaid: 0, unread: [], counted: [], more: [], same: [], any: true, ...over,
  paused: over.paused ?? (over.streams ?? []).filter((s) => s.paused).length + (over.counted ?? []).reduce((n, c) => n + c.paused, 0),
});
const emby = (id: string, label: string, streams: number, transcoding = 0, paused = 0) => ({
  id,
  label,
  streams,
  transcoding,
  paused,
  playing: Array.from({ length: streams }, (_, i) => ({ title: `${label} film ${i + 1}`, ...(i < paused ? { paused: true as const } : {}), ...(i < transcoding ? { method: "transcode" as const } : {}) })),
});
const ana = {
  source: { id: "jf", label: "Jellyfin", type: "jellyfin" as const },
  user: "Ana",
  title: "Arrival",
  paused: true,
  progress: 40,
  player: "TV",
  remote: false,
  playback: "direct" as const,
};
const LEGEND = /^Direct Play sends the file as it is/;

describe("the Streams page with Emby", () => {
  it("says what each Emby plays, transcodes and has paused, and opens it, when it alone plays", () => {
    render(<StreamsPage initial={view({ total: 4, transcoding: 1, counted: [emby("emby", "Emby", 3, 1, 3), emby("den", "Den Emby", 1)] })} />);
    const note = screen.getByText(/Listed by title/);
    expect(note.textContent).toBe("Emby: 3 streams, 1 transcoding, 3 paused · Den Emby: 1 stream. Listed by title, as who's watching isn't read from them.");
    // And which is the one (its try-out).
    expect(screen.getByText("Transcode").closest("li")!.textContent).toMatch(/^Emby film 1/);
    const link = screen.getByRole("link", { name: "Emby" });
    expect(link.getAttribute("href")).toBe("/admin/integrations/emby");
    // Its page is here (#1442), so it opens in this tab.
    expect(link.getAttribute("target")).toBeNull();
    // What's playing, each saying where from (#1482).
    expect(screen.getAllByText("Emby · Paused")).toHaveLength(3);
    screen.getByText("Den Emby film 1");
    screen.getByText("Den Emby · Playing");
    // Its paused count, not "All playing" (the try-out).
    screen.getByText("3 paused");
    // No legend over no rows, and no "nobody".
    expect(screen.queryByText(LEGEND)).toBeNull();
    expect(screen.queryByText("Nobody is watching right now.")).toBeNull();
    expect(screen.queryByText(/more not listed/)).toBeNull();
  });

  it("counts the others' paused with Emby's, and says nothing of an Emby playing nothing", () => {
    render(
      <StreamsPage
        initial={view({ streams: [ana], total: 3, counted: [emby("emby", "Emby", 2, 0, 1), emby("emby-2", "Emby 2", 0)] })}
      />
    );
    screen.getByText("Arrival");
    screen.getByText(LEGEND);
    screen.getByText("2 paused");
    expect(screen.queryByRole("link", { name: /^Emby 2/ })).toBeNull();
    screen.getByRole("link", { name: "Emby" });
    expect(screen.queryByText(/more not listed/)).toBeNull();
  });

  // #802: as much as each says.
  it("says what each takes, its quality, and what converts it", () => {
    const hevc = { size: "4K", codec: "HEVC" };
    const h264 = { size: "1080p", codec: "H.264" };
    const seen = (details: StreamDetails | undefined, more = {}) => {
      const { unmount, container } = render(<StreamsPage initial={view({ streams: [{ ...ana, method: "transcode", reasons: ["bandwidth"], quality: "8 Mbps 1080p", ...more, details }], total: 1 })} />);
      const said = [container.querySelector("li")!.querySelector("p + p")!, ...container.querySelectorAll("li .pl-12 p")].map((p) => p.textContent);
      unmount();
      return said;
    };
    // The setting the player asked for goes, where what it gets is known.
    expect(seen({ kbps: 8420, video: hevc, to: h264, decoded: "hardware", encoded: "hardware" })).toEqual([
      "Jellyfin · Ana · Paused · TV",
      "4K HEVC →to 1080p H.264 · in hardware · 8.4\u00a0Mbps",
      "Why: bandwidth",
    ]);
    expect(seen(undefined)).toEqual(["Jellyfin · Ana · Paused · 8 Mbps 1080p · TV", "Why: bandwidth"]);
    expect(seen({ to: h264, encoded: "hardware" })[1]).toBe("To 1080p H.264 · encoded in hardware");
    expect(seen({ decoded: "software", encoded: "software" }).slice(0, 2)).toEqual(["Jellyfin · Ana · Paused · 8 Mbps 1080p · TV", "Converted in software"]);
    expect(seen({ video: hevc, kbps: 320 }, { method: "direct-play", reasons: [] })).toEqual(["Jellyfin · Ana · Paused · TV", "4K HEVC · 320\u00a0kbps"]);
  });

  it("gives what they take together only where some say, and of how many", () => {
    const { unmount } = render(<StreamsPage initial={view({ streams: [ana], total: 3, bandwidth: { kbps: 31_200, streams: 3 } })} />);
    const stat = () => screen.getByText("Bandwidth").parentElement!.textContent;
    expect(stat()).toBe("Bandwidth31MbpsAcross every stream");
    unmount();
    const some = render(<StreamsPage initial={view({ streams: [ana], total: 3, bandwidth: { kbps: 900, streams: 1 } })} />);
    expect(stat()).toBe("Bandwidth900kbpsOf 1 stream · 2 unknown");
    some.unmount();
    render(<StreamsPage initial={view({ streams: [ana], total: 3 })} />);
    expect(screen.queryByText("Bandwidth")).toBeNull();
  });

  it("says that two of them read the one server", () => {
    render(<StreamsPage initial={view({ streams: [ana], total: 1, same: [{ label: "Tautulli", as: "Plex" }] })} />);
    screen.getByText("Tautulli reads the same server as Plex: what it plays is counted once.");
  });

  it("says how many of Emby's it doesn't list", () => {
    const many = { ...emby("emby", "Emby", 12), playing: [{ title: "Heat" }] };
    const more = [
      { id: "emby", label: "Emby", streams: 11 },
      { id: "jf", label: "Jellyfin", streams: 2 },
      { id: "t", label: "Tautulli", streams: 3 },
    ];
    render(<StreamsPage initial={view({ streams: [ana], total: 18, counted: [many], more })} />);
    // Each after its own server's: Emby's were at the end, under the others'.
    expect(screen.getAllByRole("listitem").map((l) => l.textContent!.replace(/(Heat|Arrival).*/, "$1"))).toEqual([
      "Heat",
      "11 more on Emby, not listed.",
      "Arrival",
      "2 more on Jellyfin, not listed.",
      "3 on Tautulli, not listed.",
    ]);
  });

  it("says nobody is watching when none plays, and doesn't when a server couldn't be read", () => {
    const { unmount } = render(<StreamsPage initial={view({ counted: [emby("emby", "Emby", 0)] })} />);
    screen.getByText("Nobody is watching right now.");
    unmount();
    render(<StreamsPage initial={view({ unread: [{ label: "Den Emby", trouble: "refused" }] })} />);
    screen.getByText("Nothing playing on the servers that could be read.");
    screen.getByText("None that could be read");
    expect(screen.queryByText(/Nobody is watching/)).toBeNull();
    expect(screen.getByRole("status").textContent).toBe("Den Emby refused the sign-in, so its streams aren’t counted here.");
  });

  // #1159: "Couldn't read Den Emby just now" of a refused key, which won't
  // come right by itself.
  it("says why a server's streams aren't counted, and just now only of one out of reach", () => {
    expect(
      unreadSaid([
        { label: "Plex", trouble: "unreachable" },
        { label: "Den Emby", trouble: "refused" },
        { label: "Jellyfin", trouble: "wrong" },
        { label: "Tautulli", trouble: "wrong" },
        { label: "Den Plex", trouble: "other" },
      ]),
    ).toBe(
      "Couldn’t reach Plex just now, so its streams aren’t counted here. Den Emby refused the sign-in, so its streams aren’t counted here. Jellyfin and Tautulli didn’t answer as they should, so their streams aren’t counted here. Couldn’t read Den Plex, so its streams aren’t counted here.",
    );
  });
});

// #802's try-out: four servers answering 500 for a minute, and 30 streams
// here as if they were live.
it("says whose streams are from before, where a server stopped answering", () => {
  render(<StreamsPage initial={view({ total: 2, paused: 1, old: ["Plex", "Emby"] })} />);
  expect(screen.getByRole("status").textContent).toBe("Plex and Emby can’t be read just now, so their streams are as they were when they last answered.");
  screen.getByText("1 paused");
});
