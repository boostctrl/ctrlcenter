import { expect, it, vi } from "vitest";
import { render } from "@testing-library/react";

const favorites: string[] = [];
const hiddenApps = new Set<string>();
vi.mock("../PrefsProvider", () => ({ useFavorites: () => ({ favorites }), useMyDashboard: () => ({ hiddenApps }) }));
const { default: PlaceNote } = await import("./PlaceNote");

// #1343: a board with nothing but Favorites is empty for whoever has none.
it("is left out for someone with favorites pinned, where that's what it goes by", () => {
  const said = (unlessPinned?: boolean, pinned?: string) => {
    const { container, unmount } = render(<PlaceNote note="Empty" unlessPinned={unlessPinned} pinned={pinned} />);
    const text = container.textContent;
    unmount();
    return text;
  };
  expect([said(), said(true), said(true, "Only admins")]).toEqual([", Empty", ", Empty", ", Empty"]);
  favorites.push("plex");
  expect([said(), said(true), said(true, "Only admins")]).toEqual([", Empty", "", ", Only admins"]);
  // Pinned and hidden, it isn't among them.
  hiddenApps.add("plex");
  expect(said(true)).toBe(", Empty");
});
