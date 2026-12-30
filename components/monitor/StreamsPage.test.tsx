import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import StreamsPage, { unreadSaid } from "./StreamsPage";
import type { StreamsView } from "@/lib/streams";

// #1116: Emby, a lighter integration, says what it plays and not to whom,
// so its streams are listed by title alone, first, and said to be.
const view = (over: Partial<StreamsView>): StreamsView => ({ streams: [], total: 0, transcoding: 0, unsaid: 0, unread: [], counted: [], same: [], any: true, ...over });
const emby = (id: string, label: string, streams: number, transcoding = 0, paused = 0) => ({
  id,
  label,
  streams,
  transcoding,
  paused,
  playing: Array.from({ length: streams }, (_, i) => ({ title: `${label} film ${i + 1}`, ...(i < paused ? { paused: true as const } : {}) })),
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
    const note = screen.getByText(/^By title alone, as who's watching isn't read from Emby:/);
    expect(note.textContent).toBe(
      "By title alone, as who's watching isn't read from Emby: Emby (opens in a new tab) 3, 1 transcoding, 3 paused · Den Emby (opens in a new tab) 1."
    );
    const link = screen.getByRole("link", { name: /^Emby\s*\(opens in a new tab\)$/ });
    expect(link.getAttribute("href")).toBe("/admin/integrations/emby");
    expect(link.getAttribute("target")).toBe("_blank");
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
    screen.getByRole("link", { name: /^Emby\s*\(opens in a new tab\)$/ });
    expect(screen.queryByText(/more not listed/)).toBeNull();
  });

  it("says that two of them read the one server", () => {
    render(<StreamsPage initial={view({ streams: [ana], total: 1, same: [{ label: "Tautulli", as: "Plex" }] })} />);
    screen.getByText("Tautulli reads the same server as Plex: what it plays is counted once.");
  });

  it("says how many of Emby's it doesn't list", () => {
    const many = { ...emby("emby", "Emby", 12), playing: [{ title: "Arrival" }] };
    render(<StreamsPage initial={view({ streams: [ana], total: 14, counted: [many] })} />);
    screen.getByText("12 more not listed.");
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
