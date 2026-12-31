import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { MediaCard } from "@/lib/media";
import { ViewAsAccount } from "../SiteHref";
import MediaWidget, { MediaWidgetOff } from "./MediaWidget";

vi.mock("../PrefsProvider", async (original) => ({
  ...(await original<typeof import("../PrefsProvider")>()),
  useViewerZone: () => ({ timezone: "UTC", zoneTag: "" }),
}));

// The Media page's rows as cards on a board (#1202).
const film = (n: number, over: Partial<MediaCard> = {}): MediaCard => ({
  key: `k${n}`,
  kind: "movie",
  name: `Film ${n}`,
  year: 2026,
  detail: "",
  at: Date.now() - 86_400_000,
  poster: `/api/media/poster/${n}`,
  ...over,
});

afterEach(cleanup);

describe("a card of the Media page's", () => {
  it("lists its titles with when, and where to watch them", () => {
    render(<MediaWidget type="mediaAdded" title="Added lately" cards={[film(1, { on: ["Plex", "Jellyfin"] }), film(2)]} />);
    const [first, ...rest] = screen.getAllByRole("listitem");
    expect(rest).toHaveLength(1);
    expect(within(first).getByText("Film 1")).toBeTruthy();
    // Only the card's own title is a heading: a tall card is named by it.
    expect(screen.getAllByRole("heading").map((h) => h.textContent)).toEqual(["Added lately"]);
    expect(first.textContent).toContain("Added yesterday");
    expect(first.textContent).toContain("On Plex and Jellyfin");
  });

  it("leads to the page from its heading, staying under View as, and not without the heading", () => {
    const href = () => screen.queryByRole("link", { name: "View all: Films coming" })?.getAttribute("href");
    const card = (showTitle?: boolean) => <MediaWidget type="mediaFilms" title="Films coming" cards={[film(1)]} showTitle={showTitle} />;
    const { rerender } = render(card());
    // Its own row there, not the page's top (#1202's try-out).
    expect(href()).toBe("/media#coming-soon");
    rerender(card(false));
    expect(href()).toBeUndefined();
    rerender(<ViewAsAccount account="sam">{card()}</ViewAsAccount>);
    expect(href()).toBe("/admin/view-as/sam/media#coming-soon");
  });

  // #1478: one poster at the left of a wide card, and the rest of it empty.
  it("gives one or two titles a wide card's width, and more of them a row of posters", () => {
    const wide = (cards: MediaCard[], more = 0) => {
      const { unmount } = render(<MediaWidget type="mediaFilms" title="Films coming" cards={cards} more={more} />);
      const classes = screen.getAllByRole("listitem")[0].className.split(" ");
      unmount();
      return [classes.includes("@lg:flex-1"), classes.includes("@lg:w-32")];
    };
    expect(wide([film(1)])).toEqual([true, false]);
    expect(wide([film(1), film(2)])).toEqual([true, false]);
    expect(wide([film(1), film(2), film(3)])).toEqual([false, true]);
    expect(wide([film(1), film(2)], 4)).toEqual([false, true]);
  });

  // #1478: one alone kept a small name by its poster, and the rest was empty.
  it("sets one title large across a wide card, with when it's out at the other end", () => {
    const name = () => screen.getByTitle(film(1).name).className.split(" ");
    const { rerender } = render(<MediaWidget type="mediaFilms" title="Films coming" cards={[film(1)]} />);
    expect(name()).toEqual(expect.arrayContaining(["@lg:text-xl", "@4xl:text-3xl"]));
    expect(screen.getByRole("listitem").querySelector(".\\@lg\\:text-end")!.textContent).not.toBe("");
    // Not beside another, nor where there are more than it has.
    for (const props of [{ cards: [film(1), film(2)] }, { cards: [film(1)], more: 1 }]) {
      rerender(<MediaWidget type="mediaFilms" title="Films coming" {...props} />);
      expect(name()).not.toContain("@lg:text-xl");
    }
  });

  // #1202's try-out: five of six, and twelve of thirteen, with nothing to
  // say so. CSS shows the one that fits the card: the row's, the list's, and
  // the list's at a set height, which lists all it has.
  it("says how many more there are than it shows", () => {
    const said = () => screen.queryAllByText(/^And \d+ more\.$/).map((e) => e.textContent);
    const { rerender } = render(<MediaWidget type="mediaFilms" title="Films coming" cards={Array.from({ length: 5 }, (_, i) => film(i))} />);
    expect(said()).toEqual([]);
    rerender(<MediaWidget type="mediaFilms" title="Films coming" cards={Array.from({ length: 6 }, (_, i) => film(i))} />);
    expect(said()).toEqual(["And 1 more."]);
    rerender(<MediaWidget type="mediaFilms" title="Films coming" cards={Array.from({ length: 12 }, (_, i) => film(i))} more={3} />);
    expect(said()).toEqual(["And 3 more.", "And 10 more.", "And 3 more."]);
  });

  it("says when there's nothing in it, when it can't be read, and what's slow", () => {
    const { rerender } = render(<MediaWidget type="mediaEpisodes" title="This week’s episodes" cards={[]} />);
    expect(screen.getByText("No episodes this week.")).toBeTruthy();
    rerender(<MediaWidget type="mediaEpisodes" title="This week’s episodes" cards={[]} unread />);
    expect(screen.getByText(/Can't be read just now/)).toBeTruthy();
    rerender(<MediaWidget type="mediaEpisodes" title="This week’s episodes" cards={[]} notes={["Slow to answer just now."]} />);
    expect(screen.getByText("Slow to answer just now.")).toBeTruthy();
    expect(screen.queryByText("No episodes this week.")).toBeNull();
  });

  it("tells an admin why it's for nobody, and where to change it", () => {
    const { rerender } = render(<MediaWidgetOff type="mediaFilms" title="Films coming" reason="off" />);
    expect(screen.getByText(/The Media page is off/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Admin → General" }).getAttribute("href")).toBe("/admin/general#settings-card-media-page");
    rerender(<MediaWidgetOff type="mediaFilms" title="Films coming" reason="unfed" />);
    expect(screen.getByText(/Choose a Radarr/)).toBeTruthy();
  });
});
