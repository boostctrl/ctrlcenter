import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MY_BOARD_ID } from "@/lib/my-board-ids";
import EmptyBoard, { ON_WALL } from "./EmptyBoard";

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
    expect(words().text).toBe("Nothing on Kitchen yet.");
    const onCustomize = vi.fn();
    expect(words({ onCustomize }).text).toBe("Nothing on Kitchen yet. Customize for everyone to put cards on it.");
    expect(words({ onCustomize, onlyAdmins: true }).text).toBe("Nothing on Kitchen yet, so only admins see it. Customize for everyone to put cards on it.");
    render(<EmptyBoard id="kitchen" name="Kitchen" here="/" onCustomize={onCustomize} />);
    fireEvent.click(screen.getByRole("button", { name: "Customize for everyone" }));
    expect(onCustomize).toHaveBeenCalledOnce();
  });

  it("stands in the middle of a wall screen, large", () => {
    expect(words({ kiosk: true })).toEqual({ text: "Nothing on Kitchen yet. Cards an admin puts on it show up here by themselves.", className: ON_WALL });
    expect(words({ kiosk: true, forOthers: "kiosk" }).className).toBe(ON_WALL);
    expect(words().className).not.toContain("m-auto");
  });

  it("says what goes on a new My board, and where", () => {
    render(<EmptyBoard id={MY_BOARD_ID} name="My board" here="/mine" />);
    expect(screen.getByText(/^Nothing on My board yet\. To pin an app here, press Customize on a board that has it, then its star\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Your dashboard" }).getAttribute("href")).toBe("/account?section=dashboard");
  });
});
