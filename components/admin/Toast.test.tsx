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

  // #1110: "…password addedNew Wi-Fi password added", as one line.
  it("reads several at once as sentences of their own", () => {
    const Two = () => {
      const toast = useToast();
      return (
        <button type="button" onClick={() => ["“Wi-Fi” added", "Couldn't save “TV”.", "“Bins” added"].forEach((m) => toast(m))}>
          go
        </button>
      );
    };
    const { container } = render(
      <ToastProvider>
        <Two />
      </ToastProvider>
    );
    fireEvent.click(screen.getByText("go"));
    expect(container.querySelector("[data-toasts]")!.textContent).toBe("“Wi-Fi” added.Couldn't save “TV”.“Bins” added.");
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

  // By keyboard its button was often further off than its eight seconds, and
  // it went from under the keyboard, or the pointer, all the same.
  it("stays while the keyboard or the pointer is on it", () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Trigger onUndo={() => {}} />
      </ToastProvider>
    );
    const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));
    const undo = () => screen.queryByRole("button", { name: "Undo" });
    fireEvent.click(screen.getByText("go"));
    wait(7000);
    act(() => undo()!.focus());
    wait(60_000);
    expect(undo()).toBeTruthy();
    // As long again once it's left.
    act(() => undo()!.blur());
    wait(7000);
    const toast = undo()!.closest("[data-toasts] > *")!;
    fireEvent.pointerEnter(toast);
    wait(60_000);
    expect(undo()).toBeTruthy();
    fireEvent.pointerLeave(toast);
    wait(7000);
    expect(undo()).toBeTruthy();
    wait(1100);
    expect(undo()).toBeNull();
  });

  it("gives the keyboard back to where it came from, unless the action took it on", () => {
    const next = document.createElement("button");
    document.body.append(next);
    const { rerender } = render(
      <ToastProvider>
        <Trigger onUndo={() => {}} />
      </ToastProvider>
    );
    const press = () => {
      act(() => screen.getByText("go").focus());
      fireEvent.click(screen.getByText("go"));
      act(() => screen.getByRole("button", { name: "Undo" }).focus());
      fireEvent.click(screen.getByRole("button", { name: "Undo" }));
      return document.activeElement;
    };
    expect(press()).toBe(screen.getByText("go"));
    rerender(
      <ToastProvider>
        <Trigger onUndo={() => next.focus()} />
      </ToastProvider>
    );
    expect(press()).toBe(next);
    next.remove();
  });

  it("does the newest one's action by Ctrl+Z where that's offered, and says so", () => {
    const did: string[] = [];
    const Two = () => {
      const toast = useToast();
      return (
        <>
          <button type="button" onClick={() => ["first", "second"].forEach((m) => toast(m, "success", { label: "Undo", onClick: () => did.push(m), keys: true }))}>
            go
          </button>
          <button type="button" onClick={() => toast("other", "success", { label: "Undo", onClick: () => did.push("other") })}>
            without
          </button>
          <textarea />
        </>
      );
    };
    render(
      <ToastProvider>
        <Two />
      </ToastProvider>
    );
    const z = (on: Element = document.body, more = {}) => fireEvent.keyDown(on, { key: "z", ctrlKey: true, ...more });
    expect(z()).toBe(true);
    fireEvent.click(screen.getByText("go"));
    fireEvent.click(screen.getByText("without"));
    expect(screen.getAllByRole("button", { name: "Undo" }).map((b) => [b.title, b.getAttribute("aria-keyshortcuts")])).toEqual([["Undo (Ctrl+Z)", "Control+Z"], ["Undo (Ctrl+Z)", "Control+Z"], ["", null]]);
    expect(screen.getByText("second").textContent).toBe("second. Ctrl+Z undoes it.");
    // A field has its own undo, and Shift is for doing again.
    z(document.querySelector("textarea")!);
    z(document.body, { shiftKey: true });
    expect(did).toEqual([]);
    expect(z()).toBe(false);
    expect(did).toEqual(["second"]);
    z(document.body, { ctrlKey: false, metaKey: true });
    expect(did).toEqual(["second", "first"]);
    z();
    expect(did).toHaveLength(2);
    expect(screen.getByText("other")).toBeTruthy();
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
  // phone over the bottom bar's tabs. #1144: at the top right, under the site
  // bar, it sat over a field or a card's buttons.
  it("sits above a phone's bottom bar and over the site bar on a larger screen, letting a press through", () => {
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
    expect(list.className).toContain("md:top-1.5");
    expect(list.className).toContain("md:items-center");
    expect(list.className).toContain("md:bottom-auto");
    const [said, withUndo] = [...list.children] as HTMLElement[];
    expect(said.className).not.toContain("pointer-events-auto");
    expect(withUndo.className).toContain("pointer-events-auto");
  });
});
