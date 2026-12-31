import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QUIET_MS, watchForUse, type PageUse } from "./whenFree";
import { leavePage } from "@/lib/account-prefs-client";

// When the page may be drawn again for another device's start board or My
// board (#1057, #1110): it swapped the whole board seconds after the browser
// came back online, over an open "Reset all settings?", over half a search
// (wiped), and mid-word in Display name.
let redraw: ReturnType<typeof vi.fn<() => void>>;
let use: PageUse;
let hidden: boolean;
const MIN = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  redraw = vi.fn<() => void>();
  use = watchForUse(redraw);
});
afterEach(() => {
  use.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

const field = (tag: "input" | "textarea", attrs: Record<string, string> = {}, into: HTMLElement = document.body) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  into.append(el);
  return el;
};
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
};

describe("drawing the page again once it's free", () => {
  it("does it at once when nobody has used the page, as a wall tablet's", () => {
    use.request();
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it("waits a minute after the last press, key or scroll", () => {
    for (const kind of ["pointerdown", "keydown", "wheel", "touchmove"]) {
      redraw.mockClear();
      document.dispatchEvent(new Event(kind));
      document.dispatchEvent(new Event("pointerup"));
      use.request();
      vi.advanceTimersByTime(MIN - 1000);
      expect(redraw).not.toHaveBeenCalled();
      vi.advanceTimersByTime(2000);
      expect(redraw).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(10 * MIN);
      expect(redraw).toHaveBeenCalledTimes(1);
    }
  });

  // #1362: a first pin made on a phone dropped the board 252px under a mouse on
  // its way to a card, 54 seconds after the last press.
  it("waits a minute after a mouse last moved, and not for one that rests", () => {
    const at = (screenX: number, screenY = 300) => document.dispatchEvent(new MouseEvent("mousemove", { screenX, screenY }));
    at(100);
    // Where it rests isn't a move.
    expect(use.free()).toBe(true);
    for (let i = 1; i <= 90; i++) {
      at(100 + i * 10);
      vi.advanceTimersByTime(1000);
      expect(use.free()).toBe(false);
    }
    expect(use.quiet()).toBe(false);
    use.request();
    // The page changing under it, and a tremble, are no moves either.
    for (let i = 0; i < 58; i++) {
      at(1000 + (i % 3));
      vi.advanceTimersByTime(1000);
    }
    expect(use.quiet()).toBe(true);
    expect(redraw).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it("doesn't wait for a mouse once the page isn't its account's", () => {
    for (const screenX of [100, 200]) document.dispatchEvent(new MouseEvent("mousemove", { screenX }));
    use.request(true);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it("does it once the page is out of sight, waiting or not", () => {
    document.dispatchEvent(new Event("keydown"));
    use.request();
    expect(redraw).not.toHaveBeenCalled();
    hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it("waits for an open dialog", () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "alertdialog");
    dialog.setAttribute("aria-modal", "true");
    document.body.append(dialog);
    use.request();
    vi.advanceTimersByTime(10 * MIN);
    expect(redraw).not.toHaveBeenCalled();
    dialog.remove();
    vi.advanceTimersByTime(MIN + 1000);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it("waits while the page is about to go by itself", () => {
    const stay = leavePage();
    use.request();
    vi.advanceTimersByTime(MIN);
    expect(redraw).not.toHaveBeenCalled();
    stay();
    vi.advanceTimersByTime(MIN + 1000);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it("waits while a search holds what was typed, and does it once it's empty", () => {
    const search = field("input", { type: "search" }) as HTMLInputElement;
    type(search, "jelly");
    use.request();
    vi.advanceTimersByTime(10 * MIN);
    expect(redraw).not.toHaveBeenCalled();
    search.value = "";
    vi.advanceTimersByTime(2000);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  // The final review of #1057: a file pasted to import, a new item's fields
  // and a theme's name, saved only by a button, went a minute after they
  // were left.
  it("waits for good for text that isn't kept as it's typed", () => {
    const paste = field("textarea");
    type(paste, "- Media:\n    - Plex:");
    use.request();
    vi.advanceTimersByTime(30 * MIN);
    expect(redraw).not.toHaveBeenCalled();
    paste.remove();
    vi.advanceTimersByTime(2000);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  // Display name, or quiet hours, held it for good on My account, as the
  // field stays in the page.
  it("lets a field kept as it's typed go a minute after its last input, unless it has the keyboard", () => {
    const section = document.createElement("div");
    section.setAttribute("data-text-kept", "true");
    document.body.append(section);
    const name = field("input", {}, section) as HTMLInputElement;
    name.focus();
    type(name, "Sam P");
    use.request();
    vi.advanceTimersByTime(5 * MIN);
    expect(redraw).not.toHaveBeenCalled();
    name.blur();
    vi.advanceTimersByTime(2000);
    expect(redraw).toHaveBeenCalledTimes(1);
    // Changed and left at once: a minute, then it does.
    type(name, "Sam");
    use.request();
    vi.advanceTimersByTime(MIN - 1000);
    expect(redraw).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2000);
    expect(redraw).toHaveBeenCalledTimes(2);
  });

  it("never counts a draft as kept inside a kept section: an editor saying so, a form, a search, a list box's field", () => {
    const section = document.createElement("div");
    section.setAttribute("data-text-kept", "true");
    const editor = document.createElement("section");
    editor.setAttribute("data-text-kept", "false");
    const form = document.createElement("form");
    section.append(editor, form);
    document.body.append(section);
    const newItem = field("input", {}, editor) as HTMLInputElement;
    const invite = field("input", {}, form) as HTMLInputElement;
    const search = field("input", { type: "search" }, section) as HTMLInputElement;
    const city = field("input", { role: "combobox" }, section) as HTMLInputElement;
    const fields = [newItem, invite, search, city];
    for (const el of fields) type(el, "half");
    use.request();
    for (const el of fields) {
      vi.advanceTimersByTime(5 * MIN);
      expect(redraw).not.toHaveBeenCalled();
      // The list box's field says itself it's kept (a city picked); the
      // rest are cleared.
      if (el === city) el.setAttribute("data-text-kept", "true");
      else el.value = "";
    }
    vi.advanceTimersByTime(2000);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it("isn't held by a switch flipped", () => {
    const box = field("input", { type: "checkbox" }) as HTMLInputElement;
    box.dispatchEvent(new Event("input", { bubbles: true }));
    use.request();
    vi.advanceTimersByTime(MIN + 1000);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it("does it after a few seconds' quiet when it's asked for soon, still not over a draft", () => {
    const draft = field("textarea");
    type(draft, "- Media:");
    use.request(true);
    vi.advanceTimersByTime(10 * MIN);
    expect(redraw).not.toHaveBeenCalled();
    draft.remove();
    document.dispatchEvent(new Event("pointerdown"));
    vi.advanceTimersByTime(QUIET_MS + 1000);
    expect(redraw).not.toHaveBeenCalled();
    document.dispatchEvent(new Event("pointerup"));
    vi.advanceTimersByTime(QUIET_MS + 1000);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it("asks nothing once stopped", () => {
    document.dispatchEvent(new Event("keydown"));
    use.request();
    use.stop();
    vi.advanceTimersByTime(10 * MIN);
    expect(redraw).not.toHaveBeenCalled();
  });
});

describe("a few seconds' quiet, for a change shown in place", () => {
  it("comes after a press, not while it's held, and at once out of sight", () => {
    expect(use.quiet()).toBe(true);
    document.dispatchEvent(new Event("pointerdown"));
    vi.advanceTimersByTime(10 * QUIET_MS);
    expect(use.quiet()).toBe(false);
    document.dispatchEvent(new Event("pointerup"));
    expect(use.quiet()).toBe(false);
    vi.advanceTimersByTime(QUIET_MS);
    expect(use.quiet()).toBe(true);
    document.dispatchEvent(new Event("scroll"));
    expect(use.quiet()).toBe(false);
    hidden = true;
    expect(use.quiet()).toBe(true);
    // Come back to: nothing has been pressed yet.
    document.dispatchEvent(new Event("visibilitychange"));
    hidden = false;
    expect(use.quiet()).toBe(true);
  });

  // The review of #1110: after a right-click, whose release never comes, a
  // dashboard on a second screen showed nothing new until it was pressed.
  it("isn't held by a right-click, a press the browser's menu took, or one let go of outside the window", () => {
    const press = (button: number) => document.dispatchEvent(Object.assign(new Event("pointerdown"), { button }));
    press(2);
    expect(use.quiet()).toBe(false);
    vi.advanceTimersByTime(QUIET_MS);
    expect(use.quiet()).toBe(true);
    for (const taken of [() => document.dispatchEvent(new Event("contextmenu")), () => window.dispatchEvent(new Event("blur"))]) {
      press(0);
      vi.advanceTimersByTime(10 * QUIET_MS);
      expect(use.quiet()).toBe(false);
      taken();
      vi.advanceTimersByTime(QUIET_MS);
      expect(use.quiet()).toBe(true);
    }
  });
});
