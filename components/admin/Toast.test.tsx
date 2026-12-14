import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import { ToastProvider, useToast } from "./Toast";

// Toasts, and the inline action Undo rides on (#307).
afterEach(() => {
  vi.useRealTimers();
});

function Trigger({ onUndo }: { onUndo?: () => void }) {
  const toast = useToast();
  return (
    <button
      type="button"
      onClick={() =>
        toast("Deleted “Plex”", "success", onUndo && { label: "Undo", onClick: onUndo })
      }
    >
      go
    </button>
  );
}

describe("ToastProvider", () => {
  it("shows a message and clears it after a few seconds", () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>
    );
    fireEvent.click(screen.getByText("go"));
    expect(screen.getByText("Deleted “Plex”")).toBeTruthy();
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.queryByText("Deleted “Plex”")).toBeNull();
  });

  it("keeps an action toast up longer, runs the action once, and dismisses", () => {
    vi.useFakeTimers();
    const onUndo = vi.fn();
    render(
      <ToastProvider>
        <Trigger onUndo={onUndo} />
      </ToastProvider>
    );
    fireEvent.click(screen.getByText("go"));
    act(() => vi.advanceTimersByTime(4000));
    const undo = screen.getByRole("button", { name: "Undo" });
    fireEvent.click(undo);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("drops a toast's pending dismissal when the page it was raised on goes away", () => {
    vi.useFakeTimers();
    const { unmount } = render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>
    );
    fireEvent.click(screen.getByText("go"));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    // Nothing left to fire into a tree that is gone.
    expect(vi.getTimerCount()).toBe(0);
  });

  // #1074: bottom right, a toast sat over the rows it reported on, and on a
  // phone over the bottom bar's tabs.
  it("sits above a phone's bottom bar and at the top right on a larger screen, letting a press through", () => {
    render(
      <ToastProvider>
        <Trigger />
        <Trigger onUndo={() => {}} />
      </ToastProvider>
    );
    const [plain, undoable] = screen.getAllByText("go");
    fireEvent.click(plain);
    fireEvent.click(undoable);
    const list = document.querySelector<HTMLElement>("[data-toasts]")!;
    expect(list.className).toContain("bottom-[calc(4.5rem+env(safe-area-inset-bottom))]");
    expect(list.className).toContain("md:top-16");
    expect(list.className).toContain("md:bottom-auto");
    const [said, withUndo] = [...list.children] as HTMLElement[];
    expect(said.className).not.toContain("pointer-events-auto");
    expect(withUndo.className).toContain("pointer-events-auto");
  });
});
