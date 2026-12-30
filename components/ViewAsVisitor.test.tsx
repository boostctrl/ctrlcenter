import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { VISITOR_ID, viewAsFrom } from "@/lib/what-they-see";
import type { SaveState } from "./admin/useAutosave";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }), usePathname: () => "/" }));

const { default: ViewAsVisitor } = await import("./ViewAsVisitor");
const { default: BoardsMenu } = await import("./BoardsMenu");
const { ConfirmProvider } = await import("./admin/Confirm");

const at = "/admin/view-as/~visitor/b/media";
beforeEach(() => window.sessionStorage.clear());

// #1206: from the layout editor to the board as a visitor gets it.
describe("View as a visitor", () => {
  const leave = async (before: SaveState, settles: SaveState) => {
    const [open, onLeave] = [vi.fn(), vi.fn()];
    // The editor's own way out, which holds what couldn't be saved.
    const leaveFor = vi.fn((go: () => void) => (settles === "error" ? false : (go(), true)));
    const props = { boardId: "media", open, leaveFor, onLeave };
    const { rerender } = render(<ViewAsVisitor {...props} save={before} />);
    await userEvent.click(screen.getByRole("link", { name: "View as a visitor" }));
    rerender(<ViewAsVisitor {...props} save="saving" />);
    expect(open).not.toHaveBeenCalled();
    expect(onLeave).not.toHaveBeenCalled();
    expect(leaveFor).not.toHaveBeenCalled();
    screen.getByRole("link", { name: "Saving first…" });
    rerender(<ViewAsVisitor {...props} save={settles} />);
    screen.getByRole("link", { name: "View as a visitor" });
    return { open, leaveFor, onLeave };
  };

  it("waits for a change that's still being saved, so the page has it", async () => {
    const { open, onLeave } = await leave("saving", "saved");
    expect(open).toHaveBeenCalledExactlyOnceWith(at);
    expect(onLeave).toHaveBeenCalledOnce();
    expect(viewAsFrom(VISITOR_ID)).toBe("/b/media?edit=1");
  });

  // #1392: it stayed in the editor with no word of why.
  it("leaves it to the editor to ask when the change couldn't be saved", async () => {
    const { open, leaveFor, onLeave } = await leave("saving", "error");
    expect(leaveFor).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
    // Kept only as it's left, without the change.
    expect(onLeave).not.toHaveBeenCalled();
    leaveFor.mock.calls[0][0]();
    expect(onLeave).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledExactlyOnceWith(at);
  });

  // The review of #1206: it left, and the change was gone.
  it("doesn't leave by itself with a change that already failed to save", () => {
    const [open, leaveFor] = [vi.fn(), vi.fn(() => false)];
    render(<ViewAsVisitor boardId="media" save="error" open={open} leaveFor={leaveFor} />);
    const link = screen.getByRole("link", { name: "View as a visitor" });
    const press = createEvent.click(link);
    fireEvent(link, press);
    expect(press.defaultPrevented).toBe(true);
    expect(leaveFor).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
  });

  it("leaves a new tab to the browser", () => {
    const open = vi.fn();
    render(<ViewAsVisitor boardId="media" save="saving" open={open} />);
    const link = screen.getByRole("link", { name: "View as a visitor" });
    const press = createEvent.click(link, { ctrlKey: true });
    fireEvent(link, press);
    expect(press.defaultPrevented).toBe(false);
    screen.getByRole("link", { name: "View as a visitor" });
  });

  it("is in the Board menu of a board open to everyone, and not of a private one", async () => {
    const boards = [
      { id: "media", name: "Media", visibility: "public" as const },
      { id: "lab", name: "Lab", visibility: "private" as const },
    ];
    for (const [id, name] of [["media", "Media"], ["lab", "Lab"]]) {
      const { unmount } = render(
        <ConfirmProvider>
          <BoardsMenu boards={boards} currentId={id} save="idle" />
        </ConfirmProvider>
      );
      await userEvent.click(screen.getByRole("button", { name: `Board: ${name}` }));
      const link = screen.queryByRole("link", { name: "View as a visitor" });
      expect(link?.getAttribute("href") ?? null).toBe(id === "media" ? at : null);
      unmount();
    }
  });
});
