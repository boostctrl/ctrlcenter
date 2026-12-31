import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AccountSyncState } from "./prefs/useAccountSync";
import { CustomizeBanner, CustomizeProvider, useCustomize } from "./Customize";

// Just for me's bar, by what the board has and where the account stands
// (#1392): what it says of each, and its Done further down the page.
const at = vi.hoisted(() => ({ canHide: true, sync: "saved", mine: null as string[] | null }));
vi.mock("./PrefsProvider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./PrefsProvider")>()),
  useMyDashboard: () => ({ canHide: at.canHide, mine: at.mine, hiddenApps: new Set(), hiddenGroups: new Set() }),
  useAccountSyncStatus: () => ({ state: at.sync as AccountSyncState }),
}));

beforeEach(() => {
  window.localStorage.clear();
  at.canHide = true;
  at.sync = "saved";
  at.mine = null;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Toggle() {
  const { toggle } = useCustomize();
  return (
    <button type="button" onClick={toggle}>
      Customize
    </button>
  );
}
const ui = (props: { apps: boolean; cards: boolean; pins?: boolean; home: boolean }, onSay?: (words: string) => void) => (
  <CustomizeProvider>
    <Toggle />
    <CustomizeBanner boardName="Kitchen" onSay={onSay} {...props} />
  </CustomizeProvider>
);
const open = () => userEvent.click(screen.getByRole("button", { name: "Customize" }));
const said = () => document.querySelector("[data-customize-said]")!.textContent!;

describe("Just for me's bar (#1392)", () => {
  it.each([
    [true, { apps: true, cards: true, home: true }, "Pin an app with its star, or hide an app, a group or any other card. Only you see this."],
    [true, { apps: true, cards: false, home: false }, "Pin an app with its star, or hide it or its whole group. Only you see this."],
    [true, { apps: false, cards: true, home: true }, "Hide any card you don't need. Only you see this."],
    [true, { apps: false, cards: false, home: false }, "There's nothing to pin or hide on Kitchen. Any card can be hidden on your home board."],
    [true, { apps: false, cards: false, home: true }, "There's nothing to pin or hide on Kitchen."],
    // A favorite pinned from another board.
    [true, { apps: false, cards: true, pins: true, home: true }, "Unpin a favorite with its star, or hide any card you don't need. Only you see this."],
    [true, { apps: false, cards: false, pins: true, home: false }, "Unpin a favorite with its star. Only you see this. Any card can be hidden on your home board."],
    [false, { apps: false, cards: false, pins: true, home: false }, "Unpin a favorite with its star. Only you see this."],
    [false, { apps: true, cards: false, home: true }, "Press the star on an app to pin it. Only you see this."],
    [false, { apps: false, cards: false, home: false }, "There's nothing to pin on Kitchen."],
  ])("offers what the board has (an account: %s, %o)", async (canHide, board, words) => {
    at.canHide = canHide;
    render(ui(board));
    await open();
    expect(said()).toBe(`Customizing. ${words}${canHide ? " To choose cards and their order, make My board on My account." : ""}`);
  });

  it("leads to the home board's own Customize, and to the My board they have", async () => {
    at.mine = [];
    render(ui({ apps: false, cards: false, home: false }));
    await open();
    expect(screen.getByRole("link", { name: "your home board" }).getAttribute("href")).toBe("/?customize=1");
    expect(said()).toContain("To choose cards and their order, arrange My board on My account.");
  });

  // Back to where the search opened it: Next puts the page back as it came,
  // at an address that no longer says so.
  it("stays closed on Back to where its address opened it", () => {
    window.history.replaceState(null, "", "/b/kitchen");
    render(<CustomizeProvider initial>{<CustomizeBanner boardName="Kitchen" apps cards home />}</CustomizeProvider>);
    expect(document.querySelector("[data-customize-banner]")).toBeNull();
  });

  // The search's Customize from another page.
  it("opens by its address, once, with the keyboard on its bar", () => {
    window.history.replaceState({ kept: true }, "", "/b/kitchen?customize=1&x=2#there");
    try {
      const arrive = (
        <CustomizeProvider initial>
          <CustomizeBanner boardName="Kitchen" apps cards home />
        </CustomizeProvider>
      );
      const { unmount } = render(arrive);
      expect(document.activeElement).toBe(document.querySelector("[data-customize-banner]"));
      expect(window.location.pathname + window.location.search + window.location.hash).toBe("/b/kitchen?x=2#there");
      expect(window.history.state).toEqual({ kept: true });
      unmount();
      // Not on a board seen as someone else.
      render(<CustomizeProvider locked initial>{<CustomizeBanner boardName="Kitchen" apps cards home />}</CustomizeProvider>);
      expect(document.querySelector("[data-customize-banner]")).toBeNull();
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("has itself said when the keyboard stays where it was", async () => {
    const say = vi.fn();
    render(ui({ apps: true, cards: true, home: true }, say));
    await open();
    expect(say.mock.calls).toEqual([[said()]]);
  });

  it.each([
    ["unsent", "Not saved to your account yet: it's kept in this browser, and sent when it can be."],
    ["off", "Not syncing with your account on this page: load it again to try once more."],
    ["signed-out", "Not saved: you've been signed out here. Sign in again, and it's sent."],
    ["saving", ""],
  ])("says where a change stands when it's %s", async (state, words) => {
    const { rerender } = render(ui({ apps: true, cards: true, home: true }));
    await open();
    expect(screen.getByRole("status").textContent).toBe("");
    at.sync = state;
    rerender(ui({ apps: true, cards: true, home: true }));
    expect(screen.getByRole("status").textContent).toBe(words);
  });

  it("keeps a Done in reach once its own is scrolled away", async () => {
    let see: (on: boolean) => void = () => {};
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(tell: (e: { isIntersecting: boolean }[]) => void) {
          see = (on) => tell([{ isIntersecting: on }]);
        }
        observe() {}
        disconnect() {}
      }
    );
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ height: 44 } as DOMRect);
    const { rerender } = render(
      <>
        <style>{".fixed { position: fixed }"}</style>
        {ui({ apps: true, cards: true, home: true })}
      </>
    );
    await open();
    expect(screen.getAllByRole("button", { name: "Done" })).toHaveLength(1);
    act(() => see(false));
    const [, floating] = screen.getAllByRole("button", { name: "Done" });
    // Where the change stands goes along with it.
    expect(floating.parentElement!.textContent).toBe("CustomizingDone");
    // What the keyboard reaches is scrolled clear of it (#1481).
    expect(document.documentElement.style.getPropertyValue("scroll-padding-bottom")).toBe("52px");
    at.sync = "unsent";
    rerender(
      <>
        <style>{".fixed { position: fixed }"}</style>
        {ui({ apps: true, cards: true, home: true })}
      </>
    );
    expect(floating.parentElement!.textContent).toBe("Not saved to your account yetDone");
    await userEvent.click(floating);
    expect(document.querySelector("[data-customize-banner]")).toBeNull();
    expect(document.documentElement.style.getPropertyValue("scroll-padding-bottom")).toBe("");
    // Opened again, it starts from what's in sight.
    await open();
    expect(screen.getAllByRole("button", { name: "Done" })).toHaveLength(1);
  });
});
