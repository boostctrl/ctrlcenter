import { useState } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../Toast";
import { NumberField } from "../ui";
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

// #1536: "Saved" stood under a number the field didn't take, and Close settled
// it on another without a word that could be read.
describe("InPlaceEditor, a number a field doesn't take", () => {
  function Every({ onChange }: { onChange: (n: number) => void }) {
    const [value, setValue] = useState(5);
    return (
      <NumberField
        label="Every (minutes)"
        min={1}
        max={60}
        value={value}
        onChange={(n) => {
          setValue(n);
          onChange(n);
        }}
      />
    );
  }
  function open(state: Partial<Parameters<typeof InPlaceEditor>[0]["state"]> = {}) {
    const did: string[] = [];
    // Gone once it's closed, as on a page.
    function Page() {
      const [here, setHere] = useState(true);
      const go = (word: string) => () => {
        did.push(word);
        setHere(false);
      };
      if (!here) return null;
      return editor(
        { save: "saved", ...state },
        { sections: [{ id: "look", label: "Look", summary: "", content: <Every onChange={(n) => did.push(`set ${n}`)} /> }], onClose: go("closed"), onDelete: go("deleted"), onDiscard: go("discarded") }
      );
    }
    render(
      <ToastProvider>
        <Page />
      </ToastProvider>
    );
    return { did, field: screen.getByLabelText("Every (minutes)"), root: screen.getByRole("region", { name: "Edit Plex" }) };
  }

  it("says so at the foot, until it's one the field takes", () => {
    const { field, root } = open();
    screen.getByText("Saved");
    fireEvent.change(field, { target: { value: "90" } });
    screen.getByText("Not saved yet. Every (minutes): enter a whole number from 1 to 60.");
    expect(screen.queryByText("Saved")).toBeNull();
    expect(root.dataset.textKept).toBe("false");
    fireEvent.change(field, { target: { value: "30" } });
    screen.getByText("Saved");
    expect(root.dataset.textKept).toBe("true");
  });

  it("says what it was set to where it can still be read, once the editor's closed", () => {
    const { did, field } = open();
    fireEvent.change(field, { target: { value: "90" } });
    fireEvent.blur(field);
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
    expect(did).toEqual(["set 60", "closed"]);
    screen.getByText("Every (minutes): set to 60, the most it takes.");
  });

  it("sets it before Escape closes it, as leaving the field does", () => {
    const { did, field } = open();
    fireEvent.change(field, { target: { value: "90" } });
    fireEvent.keyDown(field, { key: "Escape" });
    expect(did).toEqual(["set 60", "closed"]);
    screen.getByText("Every (minutes): set to 60, the most it takes.");
  });

  it("says it when a link or another item takes the editor's place, too", () => {
    function Page({ here }: { here: boolean }) {
      return <ToastProvider>{here ? editor({}, { sections: [{ id: "look", label: "Look", summary: "", content: <Every onChange={() => {}} /> }] }) : <p>Another page</p>}</ToastProvider>;
    }
    const { rerender } = render(<Page here />);
    const field = screen.getByLabelText("Every (minutes)");
    fireEvent.change(field, { target: { value: "90" } });
    fireEvent.blur(field);
    rerender(<Page here={false} />);
    screen.getByText("Every (minutes): set to 60, the most it takes.");
  });

  // The review of #1536's fix: "set to 60" over a 30, and beside "Deleted".
  it("says nothing of one that was changed again, or of what isn't kept", () => {
    for (const [press, state, last] of [
      ["Close", {}, "closed"],
      ["Delete", {}, "deleted"],
      ["Discard changes", { asking: { leave: { to: "close" }, reason: "It needs a name." } }, "discarded"],
    ] as const) {
      const { did, field } = open(state);
      fireEvent.change(field, { target: { value: "90" } });
      fireEvent.blur(field);
      if (press === "Close") fireEvent.change(field, { target: { value: "30" } });
      fireEvent.click(screen.getAllByRole("button", { name: press })[0]);
      expect(did.at(-1), press).toBe(last);
      expect(screen.queryByText(/^Every \(minutes\): set/), press).toBeNull();
      cleanup();
    }
  });

  it("says nothing on closing of one settled a while before, which was read there", () => {
    vi.useFakeTimers();
    try {
      const { field } = open();
      fireEvent.change(field, { target: { value: "90" } });
      fireEvent.blur(field);
      screen.getByText("Set to 60, the most it takes.");
      act(() => void vi.advanceTimersByTime(5000));
      fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
      expect(screen.queryByText(/^Every \(minutes\): set/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
