import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CLOSED, type EditorState } from "./editorMachine";
import InPlaceEditor from "./InPlaceEditor";

const nothing = () => {};
const editor = (state: Partial<EditorState> = {}, props: Partial<Parameters<typeof InPlaceEditor>[0]> = {}) => (
  <InPlaceEditor
    label="Edit Plex"
    icon={null}
    title="Plex"
    statusLine=""
    listName="Apps"
    sections={[{ id: "look", label: "Look", summary: "", content: <input aria-label="Name" /> }]}
    section="look"
    onSection={nothing}
    state={{ ...CLOSED, open: { kind: "item", id: "plex" }, ...state }}
    adding={false}
    noun="app"
    onClose={nothing}
    onSaveNow={nothing}
    onAdd={nothing}
    onKeepEditing={nothing}
    onDiscard={nothing}
    {...props}
  />
);

afterEach(() => vi.unstubAllGlobals());

// #1347: said at the foot of a long form, a save that failed was below the
// screen, and the change looked saved.
describe("InPlaceEditor, what stopped a save", () => {
  const sticks = () => /(^| )sticky( |$)/.test(screen.getByRole("status").parentElement!.className);

  it("stays in sight until it's put right", () => {
    const { rerender } = render(editor());
    expect(sticks()).toBe(false);
    rerender(editor({ dirty: true, save: "error", error: "Try again in a moment." }));
    screen.getByText("Couldn't save: Try again in a moment.");
    expect(sticks()).toBe(true);
    rerender(editor({ dirty: true, invalid: "It needs a name." }));
    screen.getByText("Not saved: It needs a name.");
    expect(sticks()).toBe(true);
    rerender(editor({ save: "saved" }));
    expect(sticks()).toBe(false);
  });

  it("isn't said of one that waits for Save now, which is where that's said", () => {
    render(editor({ dirty: true, held: "Saves when you press Save now." }));
    screen.getByText("Saves when you press Save now.");
    expect(sticks()).toBe(false);
  });

  // The audit's of December 31: "Saved" was half a screen below the name.
  it("keeps in sight on a phone that a change is saved, with what else can be done under it", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.startsWith("(max-width"), addEventListener: nothing, removeEventListener: nothing }));
    const { rerender } = render(editor({}, { onDelete: nothing }));
    expect(sticks()).toBe(false);
    for (const state of [{ dirty: true }, { save: "saving" as const, dirty: true }, { save: "saved" as const }]) {
      rerender(editor(state, { onDelete: nothing }));
      expect(sticks()).toBe(true);
    }
    const foot = screen.getByRole("status").parentElement!;
    const more = screen.getByRole("button", { name: "Delete" });
    expect(foot.querySelector("[data-editor-leave]")?.textContent).toBe("Close");
    expect(foot.contains(more)).toBe(false);
    expect(foot.compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // A new one has nothing saved to say so of.
    rerender(editor({ open: { kind: "new" }, dirty: true }));
    expect(sticks()).toBe(false);
  });

  it("has the question about leaving in sight too", () => {
    render(editor({ dirty: true, invalid: "It needs a name.", asking: { leave: { to: "close" }, reason: "It needs a name." } }));
    expect(screen.getByRole("group", { name: "Changes that can't be saved" }).className).toMatch(/(^| )sticky( |$)/);
  });
});

// #1268: on a phone a theme's preview was a screen and a half above the font
// being picked.
describe("InPlaceEditor, the aside once it's scrolled away", () => {
  let see: (seen: { isIntersecting: boolean; bottom: number }) => void;
  beforeEach(() => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(told: (seen: unknown[]) => void) {
          see = ({ isIntersecting, bottom }) => told([{ isIntersecting, boundingClientRect: { bottom } }]);
        }
        observe() {}
        disconnect() {}
      }
    );
  });
  const strip = () => document.querySelector<HTMLElement>("[data-aside-strip]");

  it("has its strip at the top of the screen, for as long as it's above it", () => {
    render(editor({}, { aside: <p>Preview</p>, asideStrip: <p>Small preview</p> }));
    act(() => see({ isIntersecting: true, bottom: 400 }));
    expect(strip()).toBeNull();
    act(() => see({ isIntersecting: false, bottom: -20 }));
    expect(strip()!.textContent).toBe("Small preview");
    // What it shows is in the aside, for a screen reader.
    expect(strip()!.closest("[aria-hidden]")).not.toBeNull();
    act(() => see({ isIntersecting: true, bottom: 40 }));
    expect(strip()).toBeNull();
    // Below the screen, it's still to come.
    act(() => see({ isIntersecting: false, bottom: 1400 }));
    expect(strip()).toBeNull();
  });
});
