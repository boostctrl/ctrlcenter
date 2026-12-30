import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MY_BOARD_ID } from "@/lib/my-board-ids";
import EmptyBoard, { ON_WALL } from "./EmptyBoard";
import { ViewAsAccount } from "./SiteHref";

// What a board with nothing on it says (#1343).
const words = (over: Partial<Parameters<typeof EmptyBoard>[0]> = {}) => {
  const { container, unmount } = render(<EmptyBoard id="kitchen" name="Kitchen" here="/b/kitchen" {...over} />);
  const p = container.querySelector("[data-empty-board]")!;
  const said = { text: p.textContent, className: p.className };
  unmount();
  return said;
};

describe("EmptyBoard", () => {
  it("tells an admin that only admins see it, and opens the editor", () => {
    expect(words().text).toBe("Nothing on Kitchen yet");
    const onCustomize = vi.fn();
    expect(words({ onCustomize }).text).toBe("Nothing on Kitchen yetCustomize for everyone");
    expect(words({ onlyAdmins: true }).text).toBe("Nothing on Kitchen yetOnly admins see it until it has something to show.");
    render(<EmptyBoard id="kitchen" name="Kitchen" here="/" onCustomize={onCustomize} />);
    fireEvent.click(screen.getByRole("button", { name: "Customize for everyone" }));
    expect(onCustomize).toHaveBeenCalledOnce();
  });

  it("asks a visitor to sign in where its cards aren't for them, but not under View as", () => {
    render(<EmptyBoard id="tv" name="TV" here="/b/tv" forOthers="signIn" />);
    screen.getByRole("heading", { name: "None of the cards on TV are shown to visitors" });
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/login?next=%2Fb%2Ftv");
    cleanup();
    render(
      <ViewAsAccount account="~visitor">
        <EmptyBoard id="tv" name="TV" here="/b/tv" forOthers="signIn" />
      </ViewAsAccount>
    );
    expect(screen.queryByRole("link")).toBeNull();
  });

  // A note that's still blank is on the board all the same.
  it("says of one with cards that they have nothing in them", () => {
    expect(words({ blankCards: 1 }).text).toBe("The card on Kitchen has nothing in it right now");
    expect(words({ blankCards: 2 }).text).toBe("The cards on Kitchen have nothing in them right now");
    expect(words({ id: MY_BOARD_ID, name: "My board", blankCards: 1 }).text).toMatch(/^The card on My board has nothing in it right nowTo pin an app here, /);
    // Across a room, what's to be done about it is what counts.
    expect(words({ kiosk: true, blankCards: 1 }).text).toBe("Nothing on Kitchen yet. Cards an admin puts on it show up here by themselves.");
  });

  it("stands in the middle of a wall screen, large", () => {
    expect(words({ kiosk: true })).toEqual({ text: "Nothing on Kitchen yet. Cards an admin puts on it show up here by themselves.", className: ON_WALL });
    expect(words({ kiosk: true, forOthers: "kiosk" })).toMatchObject({ text: expect.stringMatching(/^None of the cards on Kitchen are shown to visitors, so a wall screen shows none of them\. An admin can choose /), className: ON_WALL });
    expect(words().className).not.toContain("m-auto");
  });

  it("says what goes on a new My board, and where", () => {
    render(<EmptyBoard id={MY_BOARD_ID} name="My board" here="/mine" />);
    screen.getByRole("heading", { name: "Nothing on My board yet" });
    expect(screen.getByText(/^To pin an app here, press Customize on a board that has it, then its star\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Your dashboard" }).getAttribute("href")).toBe("/account?section=dashboard");
  });
});
