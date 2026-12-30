import { afterEach, describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { WallpaperFields } from "./WallpaperFields";
import type { Wallpaper } from "@/lib/theme";

// A review of the try-out's fixes: "Your own image" takes what's typed only
// on leaving the box, and only if it's an image's address. In settings that
// save themselves (admin → Look, a theme's editor) a load of the page to show
// another device's change wiped an address still being put right.
function Fields() {
  const [value, setValue] = useState<Wallpaper | null>(null);
  return (
    <div data-text-kept="true">
      <WallpaperFields value={value} onChange={setValue} idPrefix="wp" />
    </div>
  );
}

describe("WallpaperFields' own image", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("is a draft a load would lose until what's typed is taken", async () => {
    const user = userEvent.setup();
    render(<Fields />);
    const box = screen.getByLabelText("Your own image");
    expect(box.hasAttribute("data-text-kept")).toBe(false);
    await user.type(box, "not an address");
    expect(box.getAttribute("data-text-kept")).toBe("false");
    await user.tab();
    // Refused, it's still a draft.
    expect(box.getAttribute("data-text-kept")).toBe("false");
    await user.clear(box);
    await user.type(box, "https://img.example/sky.jpg");
    await user.tab();
    // Taken: the settings have it.
    expect(box.hasAttribute("data-text-kept")).toBe(false);
  });

  // #1393's try-out: Blur, Dim and Fit came in as the press began, and moved
  // what was pressed from under the pointer.
  it("takes an address left by a press once that's let go, before the click it makes", async () => {
    const user = userEvent.setup();
    const seen: boolean[] = [];
    const blur = () => screen.queryByLabelText(/^Blur/) !== null;
    render(
      <>
        <Fields />
        <button type="button" onMouseDown={() => setTimeout(() => seen.push(blur()))} onClick={() => seen.push(blur())}>
          Save as my theme
        </button>
      </>
    );
    await user.type(screen.getByLabelText("Your own image"), "https://img.example/sky.jpg");
    const save = screen.getByRole("button", { name: "Save as my theme" });
    await user.pointer({ keys: "[MouseLeft>]", target: save });
    await act(() => new Promise((r) => setTimeout(r, 0)));
    await user.pointer({ keys: "[/MouseLeft]", target: save });
    expect(seen).toEqual([false, true]);
  });

  // #1292: an http one was taken, and nothing appeared.
  it("says an http address won't do, and takes one on this site by its path", async () => {
    const user = userEvent.setup();
    render(<Fields />);
    const box = screen.getByLabelText<HTMLInputElement>("Your own image");
    await user.type(box, "http://img.example/sky.jpg");
    await user.tab();
    expect(screen.getByText(/^Use an https:\/\/ image address/)).toBeTruthy();
    await user.clear(box);
    await user.type(box, `${window.location.origin}/api/icons/sky.jpg`);
    await user.tab();
    expect(screen.queryByText(/^Use an https/)).toBeNull();
    expect(box.value).toBe("/api/icons/sky.jpg");
  });

  // #1393: one that didn't load showed nothing, with nothing said.
  it("says when no picture loads from the address, and stops once one does", async () => {
    const asked: { src: string; onload: (() => void) | null; onerror: (() => void) | null }[] = [];
    vi.stubGlobal(
      "Image",
      class {
        src = "";
        onload = null;
        onerror = null;
        constructor() {
          asked.push(this);
        }
      }
    );
    const user = userEvent.setup();
    render(<Fields />);
    const box = screen.getByLabelText<HTMLInputElement>("Your own image");
    await user.type(box, "https://img.example/gone.jpg");
    await user.tab();
    expect(asked.at(-1)!.src).toBe("https://img.example/gone.jpg");
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => asked.at(-1)!.onerror!());
    expect(screen.getByRole("alert").textContent).toMatch(/^No picture loads from that address/);
    expect(box.getAttribute("aria-describedby")).toBe(screen.getByRole("alert").id);
    // With nothing there to blur, dim or fit (#1480).
    expect(screen.queryByRole("slider")).toBeNull();
    await user.clear(box);
    await user.type(box, "https://img.example/sky.jpg");
    await user.tab();
    expect(screen.queryByRole("alert")).toBeNull();
    act(() => asked.at(-1)!.onload!());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getAllByRole("slider").length).toBe(2);
    // The keyboard on one that goes is taken to why, and not from anywhere else.
    act(() => screen.getAllByRole("slider")[0].focus());
    act(() => asked.at(-1)!.onerror!());
    await waitFor(() => expect(document.activeElement).toBe(box));
    act(() => asked.at(-1)!.onload!());
    box.blur();
    act(() => asked.at(-1)!.onerror!());
    await new Promise((r) => setTimeout(r, 250));
    expect(document.activeElement).toBe(document.body);
  });

  // #1480: it asked for an https:// address, whatever was typed.
  it("says where a plain color goes, when one is typed as the address", async () => {
    const user = userEvent.setup();
    render(<Fields />);
    const box = screen.getByLabelText<HTMLInputElement>("Your own image");
    await user.type(box, "#1a2b3c{Enter}");
    expect(screen.getByRole("alert").textContent).toMatch(/^That's a color, not a picture\./);
    await user.clear(box);
    await user.type(box, "sky.jpg{Enter}");
    expect(screen.getByRole("alert").textContent).toMatch(/^Use an https:\/\/ image address/);
  });

  // #1480: it said so only on Enter, or on leaving the box.
  it("says at a pause in the typing whether it's an address, and not of the start of one", () => {
    vi.useFakeTimers();
    try {
      render(<Fields />);
      const box = screen.getByLabelText<HTMLInputElement>("Your own image");
      const type = (value: string, wait: number) => {
        fireEvent.change(box, { target: { value } });
        act(() => void vi.advanceTimersByTime(wait));
      };
      type("sky.jpg", 500);
      expect(screen.queryByRole("alert")).toBeNull();
      type("sky.jpgs", 2000);
      expect(screen.getByRole("alert").textContent).toMatch(/^Use an https:\/\/ image address/);
      expect(box.getAttribute("aria-invalid")).toBe("true");
      // Gone as it's typed on.
      type("http", 0);
      expect(screen.queryByRole("alert")).toBeNull();
      act(() => void vi.advanceTimersByTime(2000));
      expect(screen.queryByRole("alert")).toBeNull();
      type("https://img.example/sky.jpg", 2000);
      expect(screen.queryByRole("alert")).toBeNull();
      const said = screen.getByText("Press Enter, or leave the box, to use this address.", { selector: "[role=status]" });
      expect(box.getAttribute("aria-describedby")).toBe(said.id);
      // Not asked for before that: half an address is another picture.
      expect(screen.queryByRole("slider")).toBeNull();
      fireEvent.keyDown(box, { key: "Enter" });
      expect(screen.queryByText(/^Press Enter/)).toBeNull();
      expect(screen.getAllByRole("slider")).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says a picture that's slow is on its way", () => {
    vi.useFakeTimers();
    const asked: { onload: (() => void) | null; onerror: (() => void) | null }[] = [];
    vi.stubGlobal(
      "Image",
      class {
        src = "";
        onload = null;
        onerror = null;
        constructor() {
          asked.push(this);
        }
      }
    );
    try {
      render(<Fields />);
      const box = screen.getByLabelText<HTMLInputElement>("Your own image");
      const take = (value: string) => {
        fireEvent.change(box, { target: { value } });
        fireEvent.keyDown(box, { key: "Enter" });
      };
      take("https://img.example/sky.jpg");
      act(() => void vi.advanceTimersByTime(300));
      expect(screen.queryByText(/^Loading/)).toBeNull();
      act(() => void vi.advanceTimersByTime(300));
      screen.getByText("Loading the picture…", { selector: "[role=status]" });
      act(() => asked.at(-1)!.onload!());
      expect(screen.queryByText(/^Loading/)).toBeNull();
      // One that comes at once has nothing said of it.
      take("https://img.example/sea.jpg");
      act(() => asked.at(-1)!.onload!());
      act(() => void vi.advanceTimersByTime(5000));
      expect(screen.queryByText(/^Loading/)).toBeNull();
      take("https://img.example/gone.jpg");
      act(() => void vi.advanceTimersByTime(5000));
      act(() => asked.at(-1)!.onerror!());
      expect(screen.queryByText(/^Loading/)).toBeNull();
      expect(screen.getByRole("alert").textContent).toMatch(/^No picture loads/);
    } finally {
      vi.useRealTimers();
    }
  });
});
