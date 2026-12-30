import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { LayoutWidget } from "@/lib/layout";
import { saveBoardLayout } from "./admin/settingsApi";
import { useLayoutEditor, type EditableLayout } from "./useLayoutEditor";
import { usePointerReorder } from "./usePointerReorder";

// One router object across renders, as Next's app router provides.
const router = vi.hoisted(() => ({ push: () => {}, refresh: () => {}, replace: () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("./admin/settingsApi", () => ({ saveBoardLayout: vi.fn(async () => ({})) }));

// The layout editor's state hook (#290): the editing hotkeys around a drag,
// its autosave after a gesture, the undo edge cases (#400), and the
// toolbar's Undo and Redo ignored during a gesture or a move (#432).
const initial: EditableLayout = {
  sections: [
    { id: "notes-1", type: "notes", span: 24, hidden: false },
    { id: "apps-1", type: "apps", span: 12, hidden: false },
  ],
  scale: 100,
  gap: 32,
  topGap: 64,
};

function setup(canEdit = true) {
  const setEditing = vi.fn();
  const gridRef = { current: null };
  const hook = renderHook(
    ({ editing }: { editing: boolean }) =>
      useLayoutEditor({ boardId: "home", isHome: true, canEdit, initial, editing, setEditing, gridRef }),
    { initialProps: { editing: true } }
  );
  return { ...hook, setEditing };
}

// Escape as the page gets it: bubbling, so window's capture listeners run.
const escape = () =>
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });

// Ctrl+Z (undo), Ctrl+Shift+Z or Ctrl+Y (redo) as the page gets them.
const hotkey = (key: string, shift = false) =>
  act(() => {
    document.body.dispatchEvent(
      new KeyboardEvent("keydown", { key, ctrlKey: true, shiftKey: shift, bubbles: true, cancelable: true })
    );
  });

const spanOf = (layout: EditableLayout, id: string) => layout.sections.find((w) => w.id === id)?.span;

afterEach(() => {
  vi.useRealTimers();
  vi.mocked(saveBoardLayout).mockClear();
  document.body.innerHTML = "";
  window.sessionStorage.clear();
});

describe("useLayoutEditor", () => {
  it("leaves edit mode on Escape with nothing selected", () => {
    const { setEditing } = setup();
    escape();
    expect(setEditing).toHaveBeenCalledWith(false);
  });

  it("leaves Escape to the toolbar's open Size and spacing (#746)", () => {
    const { setEditing } = setup();
    const open = document.createElement("div");
    open.setAttribute("data-editor-sizes", "");
    document.body.append(open);
    escape();
    expect(setEditing).not.toHaveBeenCalled();
    open.remove();
    escape();
    expect(setEditing).toHaveBeenCalledWith(false);
  });

  // #1386: each to what its own kind still reads at, however it's narrowed.
  it("narrows no card past its kind's least, alone or with others", () => {
    const greeting = { id: "greeting", type: "greeting" as const, span: 16, hidden: false };
    const { result } = renderHook(() =>
      useLayoutEditor({ boardId: "home", isHome: true, canEdit: true, initial: { ...initial, sections: [greeting, ...initial.sections] }, editing: true, setEditing: () => {}, gridRef: { current: null } })
    );
    const spans = () => ["greeting", "notes-1"].map((id) => spanOf(result.current.layout, id));
    act(() => result.current.setWidgetSpan("notes-1", 1));
    expect(spans()[1]).toBe(6);
    act(() => {
      result.current.select("greeting");
      result.current.toggleSelected("notes-1");
    });
    act(() => result.current.setWidgetSpan("notes-1", 1));
    expect(spans()).toEqual([8, 6]);
    act(() => result.current.stepSelected("span", 1, () => 0));
    for (let i = 0; i < 3; i++) act(() => result.current.stepSelected("span", -1, () => 0));
    expect(spans()).toEqual([8, 6]);
  });

  // #1481: a drag that made one wider and came back stopped at its kind's least.
  it("lets a drag take a narrow card back to where it began", () => {
    const narrow = { id: "rules", type: "notes" as const, span: 3, hidden: false };
    const { result } = renderHook(() =>
      useLayoutEditor({ boardId: "home", isHome: true, canEdit: true, initial: { ...initial, sections: [narrow] }, editing: true, setEditing: () => {}, gridRef: { current: null } })
    );
    const to = (span: number, from?: number) => {
      act(() => result.current.setWidgetSpan("rules", span, from));
      return spanOf(result.current.layout, "rules");
    };
    expect([to(10, 3), to(3, 3)]).toEqual([10, 3]);
    // Let go of wider, it's any other card of its kind.
    expect([to(10, 3), to(3)]).toEqual([10, 6]);
  });

  it("ignores Escape while a resize drag or a held stepper is in progress (#400)", () => {
    const { result, setEditing } = setup();
    act(() => result.current.gesture.begin());
    escape();
    expect(setEditing).not.toHaveBeenCalled();
    act(() => result.current.gesture.end());
    escape();
    expect(setEditing).toHaveBeenCalledWith(false);
  });

  it("ignores the undo and redo hotkeys during a gesture, so one resize is one undo step (#424)", () => {
    const { result } = setup();
    // Two older changes, the newer one undone, so both stacks have a step
    // a stray hotkey could take.
    act(() => result.current.setWidgetSpan("notes-1", 20));
    act(() => result.current.setWidgetSpan("notes-1", 16));
    act(() => result.current.undoLast());
    expect(spanOf(result.current.layout, "notes-1")).toBe(20);
    // A resize drag: Redo before its first change, Undo between its changes.
    act(() => result.current.gesture.begin());
    hotkey("z", true);
    expect(spanOf(result.current.layout, "notes-1")).toBe(20);
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.setWidgetSpan("apps-1", 10));
    hotkey("z");
    expect(spanOf(result.current.layout, "apps-1")).toBe(10);
    act(() => result.current.setWidgetSpan("apps-1", 8));
    hotkey("y");
    expect(spanOf(result.current.layout, "apps-1")).toBe(8);
    act(() => result.current.gesture.end());
    // One press takes back the whole resize and nothing older; Redo
    // restores it whole; the next press reaches the older change.
    hotkey("z");
    expect(spanOf(result.current.layout, "apps-1")).toBe(12);
    expect(spanOf(result.current.layout, "notes-1")).toBe(20);
    hotkey("z", true);
    expect(spanOf(result.current.layout, "apps-1")).toBe(8);
    hotkey("z");
    hotkey("z");
    expect(spanOf(result.current.layout, "apps-1")).toBe(12);
    expect(spanOf(result.current.layout, "notes-1")).toBe(24);
    expect(result.current.canUndo).toBe(false);
  });

  it("ignores the toolbar's Undo and Redo during a gesture, so one resize is still one undo step (#432)", () => {
    const { result } = setup();
    // Two older changes, the newer one undone, so both stacks have a step a
    // stray tap could take.
    act(() => result.current.setWidgetSpan("notes-1", 20));
    act(() => result.current.setWidgetSpan("notes-1", 16));
    act(() => result.current.undoLast());
    expect(spanOf(result.current.layout, "notes-1")).toBe(20);
    // A resize drag with a second finger on the toolbar, calling undoLast
    // and redoLast as its buttons do: Redo before the drag's first change,
    // Undo between its changes.
    act(() => result.current.gesture.begin());
    act(() => result.current.redoLast());
    expect(spanOf(result.current.layout, "notes-1")).toBe(20);
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.setWidgetSpan("apps-1", 10));
    act(() => result.current.undoLast());
    expect(spanOf(result.current.layout, "apps-1")).toBe(10);
    act(() => result.current.setWidgetSpan("apps-1", 8));
    act(() => result.current.redoLast());
    expect(spanOf(result.current.layout, "apps-1")).toBe(8);
    act(() => result.current.gesture.end());
    // One Undo takes back the whole resize and nothing older; Redo restores
    // it whole; the next Undo reaches the older change.
    act(() => result.current.undoLast());
    expect(spanOf(result.current.layout, "apps-1")).toBe(12);
    expect(spanOf(result.current.layout, "notes-1")).toBe(20);
    act(() => result.current.redoLast());
    expect(spanOf(result.current.layout, "apps-1")).toBe(8);
    act(() => result.current.undoLast());
    act(() => result.current.undoLast());
    expect(spanOf(result.current.layout, "apps-1")).toBe(12);
    expect(spanOf(result.current.layout, "notes-1")).toBe(24);
    expect(result.current.canUndo).toBe(false);
  });

  // The editor with the card-moving hook beside it, as Dashboard wires them,
  // and a card mid-drag: a mouse press moved past the slop. `prepare` runs
  // against the editor before the press.
  function setupMidDrag(
    setEditing: (editing: boolean) => void = vi.fn(),
    prepare?: (editor: ReturnType<typeof useLayoutEditor>) => void
  ) {
    const gridRef = { current: null };
    const trayRef = { current: null };
    const hook = renderHook(
      ({ setEditing }: { setEditing: (editing: boolean) => void }) => {
        const editor = useLayoutEditor({ boardId: "home", isHome: true, canEdit: true, initial, editing: true, setEditing, gridRef });
        const pointer = usePointerReorder({
          enabled: true,
          gridRef,
          trayRef,
          onMove: () => {},
          onHide: () => {},
          onPlace: () => {},
          dragging: editor.dragging,
        });
        return { editor, pointer };
      },
      { initialProps: { setEditing } }
    );
    const card = document.createElement("div");
    document.body.append(card);
    const press = {
      button: 0,
      pointerType: "mouse",
      pointerId: 1,
      clientX: 100,
      clientY: 300,
      target: card,
      currentTarget: card,
    } as unknown as ReactPointerEvent<HTMLElement>;
    if (prepare) act(() => prepare(hook.result.current.editor));
    act(() => hook.result.current.pointer.begin(press, "notes-1", 0));
    act(() => {
      window.dispatchEvent(new PointerEvent("pointermove", { pointerId: 1, clientX: 130, clientY: 300 }));
    });
    expect(hook.result.current.pointer.drag?.id).toBe("notes-1");
    return hook;
  }

  it("lets Escape cancel a card being moved without leaving edit mode (#400)", () => {
    const setEditing = vi.fn();
    const { result } = setupMidDrag(setEditing);
    escape();
    expect(result.current.pointer.drag).toBeNull();
    expect(setEditing).not.toHaveBeenCalled();
    // Once the drag is over, Escape leaves edit mode as before.
    escape();
    expect(setEditing).toHaveBeenCalledWith(false);
  });

  it("cancels the move alone whichever Escape listener runs first (#400)", () => {
    // Both listen on window in the capture phase. The editor's is normally
    // the older, so it runs first; a re-registration mid-drag (a new
    // setEditing here) puts it after the drag's instead.
    const { result, rerender } = setupMidDrag();
    const setEditing = vi.fn();
    rerender({ setEditing });
    escape();
    expect(result.current.pointer.drag).toBeNull();
    expect(setEditing).not.toHaveBeenCalled();
  });

  it("ignores the undo hotkey while a card is being moved (#424)", () => {
    const { result } = setupMidDrag(vi.fn(), (editor) => editor.setWidgetSpan("notes-1", 12));
    hotkey("z");
    expect(spanOf(result.current.editor.layout, "notes-1")).toBe(12);
    expect(result.current.pointer.drag?.id).toBe("notes-1");
    // Dropped back where it was, so nothing changes, and Undo works again.
    act(() => {
      window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, clientX: 130, clientY: 300 }));
    });
    expect(result.current.pointer.drag).toBeNull();
    hotkey("z");
    expect(spanOf(result.current.editor.layout, "notes-1")).toBe(24);
  });

  it("ignores the toolbar's Undo while a card is being moved (#432)", () => {
    const { result } = setupMidDrag(vi.fn(), (editor) => editor.setWidgetSpan("notes-1", 12));
    act(() => result.current.editor.undoLast());
    expect(spanOf(result.current.editor.layout, "notes-1")).toBe(12);
    expect(result.current.pointer.drag?.id).toBe("notes-1");
    act(() => {
      window.dispatchEvent(new PointerEvent("pointerup", { pointerId: 1, clientX: 130, clientY: 300 }));
    });
    expect(result.current.pointer.drag).toBeNull();
    act(() => result.current.editor.undoLast());
    expect(spanOf(result.current.editor.layout, "notes-1")).toBe(24);
  });

  it("keeps saving after a gesture that edit mode's end cut short (#400)", async () => {
    vi.useFakeTimers();
    const { result, rerender } = setup();
    // A resize drag begins, changes the card, and edit mode ends under it
    // (its handle unmounted before the pointerup that would have ended it).
    act(() => result.current.gesture.begin());
    act(() => result.current.setWidgetSpan("apps-1", 10));
    act(() => result.current.doneEditing());
    rerender({ editing: false });
    rerender({ editing: true });
    act(() => result.current.setWidgetSpan("apps-1", 6));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    const saved = vi.mocked(saveBoardLayout).mock.lastCall?.[1];
    expect(saved?.sections?.find((w) => w.widget === "apps-1")?.span).toBe(6);
  });

  it("saves a spacing change undone back to what the page loaded with (#1204)", async () => {
    vi.useFakeTimers();
    const { result } = setup();
    act(() => result.current.setGap(36));
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(vi.mocked(saveBoardLayout).mock.lastCall?.[1].gap).toBe(36);
    hotkey("z");
    expect(result.current.layout.gap).toBe(32);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(vi.mocked(saveBoardLayout).mock.lastCall?.[1].gap).toBe(32);
  });

  it("records no undo step for a change that changes nothing (#400)", () => {
    const { result } = setup();
    // End on a card already at 24 columns.
    act(() => result.current.setWidgetSpan("notes-1", 24));
    expect(result.current.canUndo).toBe(false);
    act(() => result.current.setWidgetSpan("notes-1", 12));
    act(() => result.current.undoLast());
    expect(spanOf(result.current.layout, "notes-1")).toBe(24);
    expect(result.current.canRedo).toBe(true);
    // Another clamped no-op leaves the redo stack alone too.
    act(() => result.current.setWidgetSpan("notes-1", 40));
    expect(result.current.canUndo).toBe(false);
    expect(result.current.canRedo).toBe(true);
    act(() => result.current.redoLast());
    expect(spanOf(result.current.layout, "notes-1")).toBe(12);
  });

  it("keeps a widget added from the palette in the tray when its placement is undone (#400)", () => {
    const { result } = setup();
    const row: LayoutWidget = { id: "notes-2", type: "notes", span: 12, hidden: true };
    act(() => result.current.adoptWidget(row));
    // Adoption is not an undo step; the placement is.
    expect(result.current.canUndo).toBe(false);
    expect(result.current.layout.sections.at(-1)).toEqual(row);
    act(() =>
      result.current.mutateSections((sections) => [
        ...sections.filter((w) => w.id !== row.id),
        { ...row, hidden: false },
      ])
    );
    expect(result.current.layout.sections.at(-1)).toEqual({ ...row, hidden: false });
    act(() => result.current.undoLast());
    expect(result.current.layout.sections.find((w) => w.id === row.id)).toEqual(row);
    expect(result.current.canUndo).toBe(false);
    act(() => result.current.redoLast());
    expect(result.current.layout.sections.find((w) => w.id === row.id)?.hidden).toBe(false);
    // Revert keeps it in the tray as well.
    act(() => result.current.revertLayout());
    expect(result.current.layout.sections.find((w) => w.id === row.id)).toEqual(row);
  });
});

describe("useLayoutEditor's sections (#829)", () => {
  const card = (id: string, area?: string, hidden = false): LayoutWidget => ({ id, type: "notes", span: 8, hidden, ...(area ? { area } : {}) });
  const open = (sections: LayoutWidget[], over: Partial<EditableLayout> = {}) =>
    renderHook(() => useLayoutEditor({ boardId: "home", isHome: true, canEdit: true, initial: { ...initial, sections, ...over }, editing: true, setEditing: () => {}, gridRef: { current: null } })).result;
  const order = (l: EditableLayout) => l.sections.map((w) => `${w.id}${w.area ? `:${w.area}` : ""}`).join(" ");

  it("puts cards under a new title, where the first of them is", () => {
    const at = open([card("a"), card("b"), card("c"), card("d")]);
    let id = "";
    act(() => void (id = at.current.makeArea(["b", "d"])));
    expect(order(at.current.layout)).toBe(`a b:${id} d:${id} c`);
    expect(at.current.layout.areas).toEqual([{ id, title: "New section" }]);
    act(() => at.current.editArea(id, (a) => ({ ...a, title: "Films" })));
    expect(at.current.layout.areas).toEqual([{ id, title: "Films" }]);
    act(() => at.current.undoLast());
    act(() => at.current.undoLast());
    expect(at.current.layout).toEqual({ ...initial, sections: [card("a"), card("b"), card("c"), card("d")] });
  });

  it("takes a card in after its others, and out to just after it", () => {
    const at = open([card("a"), card("b", "s"), card("c", "s"), card("d")], { areas: [{ id: "s", title: "Films" }] });
    act(() => at.current.setCardsArea(["a", "d"], "s"));
    expect(order(at.current.layout)).toBe("b:s c:s a:s d:s");
    act(() => at.current.setCardsArea(["b", "c"], null));
    expect(order(at.current.layout)).toBe("a:s d:s b c");
    const steps = at.current.canUndo;
    act(() => at.current.setCardsArea(["b"], null));
    expect(at.current.canUndo).toBe(steps);
  });

  it("is gone with its last card, and apart leaves them where they were", () => {
    const areas = [{ id: "s", title: "Films" }];
    const at = open([card("a"), card("b", "s"), card("c", "s", true)], { areas });
    act(() => at.current.setCardsArea(["b"], null));
    expect(at.current.layout.areas).toEqual(areas);
    act(() => at.current.setCardsArea(["c"], null));
    expect(at.current.layout.areas).toBeUndefined();
    act(() => at.current.undoLast());
    act(() => at.current.undoLast());
    act(() => at.current.dropArea("s"));
    expect(order(at.current.layout)).toBe("a b c");
    expect(at.current.layout.areas).toBeUndefined();
    act(() => at.current.undoLast());
    act(() => at.current.forgetWidget("b"));
    expect(at.current.layout.areas).toEqual(areas);
    act(() => at.current.forgetWidget("c"));
    expect(at.current.layout.areas).toBeUndefined();
  });

  it("puts a card added after one of a section's in it too", () => {
    const at = open([card("a"), card("b", "s"), card("c")], { areas: [{ id: "s", title: "Films" }] });
    act(() => at.current.placeNew({ ...card("n"), hidden: true }, "b"));
    expect(order(at.current.layout)).toBe("a b:s n:s c");
    act(() => at.current.placeNew({ ...card("m", "s"), hidden: true }, "c"));
    expect(order(at.current.layout)).toBe("a b:s n:s c m");
  });

  it("stays where a phone has it when a card joins it, and the card goes to it", () => {
    const at = open([card("a"), card("b", "s"), card("c", "s"), card("d")], {
      areas: [{ id: "s", title: "Films" }],
      phone: [{ widget: "a" }, { widget: "d" }, { widget: "b" }, { widget: "c" }],
    });
    act(() => at.current.setCardsArea(["a"], "s"));
    expect(at.current.layout.phone).toEqual([{ widget: "d" }, { widget: "b" }, { widget: "c" }, { widget: "a" }]);
  });

  it("goes back to a phone's own order with Revert", () => {
    const was = { areas: [{ id: "s", title: "Films" }], phone: [{ widget: "b" }, { widget: "a" }, { widget: "c" }] };
    const at = open([card("a"), card("b", "s"), card("c", "s")], was);
    const before = at.current.layout;
    act(() => at.current.setCardsArea(["b"], null));
    expect(at.current.layout).not.toEqual(before);
    act(() => at.current.revertLayout());
    expect(at.current.layout).toEqual(before);
  });

  it("gives a copy its card's section only in the steps that have it", () => {
    const at = open([card("a"), card("b")]);
    let id = "";
    act(() => void (id = at.current.makeArea(["b"])));
    act(() => at.current.adoptWidget({ ...card("n", id), hidden: true }));
    act(() => at.current.placeNew(card("n", id), "b"));
    expect(order(at.current.layout)).toBe(`a b:${id} n:${id}`);
    act(() => at.current.undoLast());
    expect(order(at.current.layout)).toBe(`a b:${id} n:${id}`);
    act(() => at.current.undoLast());
    expect(order(at.current.layout)).toBe("a b n");
  });
});

// #1206's try-out: a look at the board as a visitor took Undo with it, and
// Revert then went back only as far as the look.
describe("useLayoutEditor, back from a look at the board as a visitor", () => {
  const open = (from: EditableLayout, boardId = "home") =>
    renderHook(() => useLayoutEditor({ boardId, isHome: true, canEdit: true, initial: from, editing: true, setEditing: () => {}, gridRef: { current: null } }));
  // As the page builds them from what's stored, in another order.
  const stored = (layout: EditableLayout): EditableLayout => ({
    ...layout,
    sections: layout.sections.map((w) => Object.fromEntries(Object.entries(w).reverse()) as unknown as LayoutWidget),
  });
  const leave = () => {
    const { result, unmount } = open(initial);
    act(() => result.current.setWidgetSpan("notes-1", 12));
    act(() => result.current.setWidgetHeight("notes-1", 300));
    act(() => result.current.undoLast());
    act(() => result.current.select("notes-1"));
    act(() => result.current.keepSession());
    const left = stored(result.current.layout);
    unmount();
    return left;
  };

  it("has its Undo, Redo and Revert, and the card that was selected", async () => {
    const left = leave();
    const { result } = open(left);
    await waitFor(() => expect(result.current.selectedId).toBe("notes-1"));
    expect([result.current.canUndo, result.current.canRedo, result.current.canRevert]).toEqual([true, true, true]);
    act(() => result.current.undoLast());
    expect(spanOf(result.current.layout, "notes-1")).toBe(24);
    act(() => result.current.redoLast());
    act(() => result.current.setWidgetSpan("apps-1", 6));
    act(() => result.current.revertLayout());
    expect(result.current.layout).toEqual(initial);
    expect(result.current.canRevert).toBe(false);
  });

  it("starts afresh on another board, after a change made elsewhere, and once taken up", () => {
    const fresh = (from: EditableLayout, board?: string) => {
      const { result, unmount } = open(from, board);
      const has = result.current.canUndo;
      unmount();
      return !has;
    };
    expect(fresh(leave(), "media")).toBe(true);
    expect(fresh({ ...leave(), gap: 8 })).toBe(true);
    const left = leave();
    expect([fresh(left), fresh(left)]).toEqual([false, true]);
  });

  it("starts afresh once editing was finished with Done", () => {
    const left = leave();
    const { result, unmount } = open(left);
    act(() => result.current.keepSession());
    act(() => result.current.doneEditing());
    unmount();
    expect(open(left).result.current.canUndo).toBe(false);
  });
});

describe("the phone's view (#828)", () => {
  const phoneOf = (l: EditableLayout) => l.phone?.map((r) => (r.hidden ? `-${r.widget}` : r.widget)).join(" ");
  const swap = (list: LayoutWidget[]) => [...list].reverse();

  it("gives a phone an order of its own, and leaves the board's alone", () => {
    const { result } = setup();
    act(() => result.current.setDevice("phone"));
    act(() => result.current.mutateSections(swap));
    expect(phoneOf(result.current.layout)).toBe("apps-1 notes-1");
    expect(result.current.layout.sections).toEqual(initial.sections);
    expect(result.current.cards.map((w) => w.id)).toEqual(["apps-1", "notes-1"]);
    act(() => result.current.setDevice("wide"));
    expect(result.current.cards.map((w) => w.id)).toEqual(["notes-1", "apps-1"]);
  });

  it("hides a card on phones alone, and shows it again", () => {
    const { result } = setup();
    act(() => result.current.setDevice("phone"));
    act(() => result.current.toggleWidgetHidden("notes-1"));
    expect(phoneOf(result.current.layout)).toBe("-notes-1 apps-1");
    expect(result.current.layout.sections[0].hidden).toBe(false);
    act(() => result.current.toggleWidgetHidden("notes-1"));
    // As the board has it again, so it follows it.
    expect(result.current.layout.phone).toBeUndefined();
    expect(result.current.device).toBe("phone");
  });

  it("follows the board again when it's reset, and Undo brings it back", () => {
    const { result } = setup();
    act(() => result.current.setDevice("phone"));
    act(() => result.current.mutateSections(swap));
    act(() => result.current.resetPhone());
    expect(result.current.layout.phone).toBeUndefined();
    act(() => result.current.setDevice("wide"));
    hotkey("z");
    expect(phoneOf(result.current.layout)).toBe("apps-1 notes-1");
    // To where the step is seen.
    expect(result.current.device).toBe("phone");
  });

  it("puts a new card beside the same one on both", () => {
    const { result } = setup();
    act(() => result.current.setDevice("phone"));
    act(() => result.current.mutateSections(swap));
    act(() => result.current.placeNew({ id: "new", type: "notes", span: 8, hidden: true }, "apps-1"));
    expect(phoneOf(result.current.layout)).toBe("apps-1 new notes-1");
    expect(result.current.layout.sections.map((w) => w.id)).toEqual(["notes-1", "apps-1", "new"]);
    expect(result.current.layout.sections[2].hidden).toBe(false);
  });

  it("forgets a deleted card on both, and in every step", () => {
    const { result } = setup();
    act(() => result.current.setDevice("phone"));
    act(() => result.current.mutateSections(swap));
    act(() => result.current.forgetWidget("notes-1"));
    expect(phoneOf(result.current.layout)).toBe("apps-1");
    hotkey("z");
    expect(JSON.stringify(result.current.layout)).not.toContain("notes-1");
  });

  it("saves the phone's list and the rows each on their own", async () => {
    vi.useFakeTimers();
    const { result } = setup();
    act(() => result.current.setDevice("phone"));
    act(() => result.current.mutateSections(swap));
    await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
    expect(vi.mocked(saveBoardLayout).mock.lastCall?.[1]).toEqual({ phone: [{ widget: "apps-1" }, { widget: "notes-1" }] });
    // Not again with a change to the wide screen, which another tab may
    // have made since; and null once it's reset.
    act(() => result.current.setDevice("wide"));
    act(() => result.current.setWidgetSpan("notes-1", 6));
    await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
    expect(vi.mocked(saveBoardLayout).mock.lastCall?.[1]).not.toHaveProperty("phone");
    act(() => result.current.resetPhone());
    await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
    expect(vi.mocked(saveBoardLayout).mock.lastCall?.[1]).toEqual({ phone: null });
  });

  it("stays on the phone's view when Undo takes back a card added there, and lets go of the others when it leaves", () => {
    const { result } = setup();
    act(() => result.current.setDevice("phone"));
    act(() => result.current.mutateSections(swap));
    act(() => result.current.placeNew({ id: "new", type: "notes", span: 8, hidden: true }, null));
    expect(result.current.cards.map((w) => w.id)).toEqual(["apps-1", "notes-1", "new"]);
    hotkey("z");
    expect(result.current.device).toBe("phone");
    act(() => result.current.setDevice("wide"));
    act(() => result.current.setWidgetSpan("notes-1", 6));
    act(() => result.current.setDevice("phone"));
    act(() => result.current.select("notes-1"));
    // A width isn't there to see on a phone.
    hotkey("z");
    expect(result.current.device).toBe("wide");
    expect(result.current.selectedId).toBeNull();
  });

  it("leaves a copy out on phones as the card it's of is, but not a new card", () => {
    const { result } = setup();
    act(() => result.current.setDevice("phone"));
    act(() => result.current.toggleWidgetHidden("notes-1"));
    act(() => result.current.setDevice("wide"));
    act(() => result.current.placeCopies([{ row: { id: "copy", type: "notes", span: 8, hidden: true }, of: "notes-1", after: "notes-1" }]));
    act(() => result.current.placeNew({ id: "new", type: "notes", span: 8, hidden: true }, "notes-1"));
    expect(phoneOf(result.current.layout)).toBe("-notes-1 new -copy apps-1");
  });

  it("follows the board once the only card its list names is deleted", () => {
    const { result } = setup();
    act(() => result.current.setDevice("phone"));
    act(() => result.current.mutateSections(swap));
    act(() => result.current.forgetWidget("notes-1"));
    act(() => result.current.forgetWidget("apps-1"));
    expect(result.current.layout.phone).toBeUndefined();
  });

  it("starts on the phone's own order on a phone that has one, and on the board's otherwise", () => {
    const was = window.matchMedia;
    window.matchMedia = ((query: string) => ({ media: query, matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
    try {
      const at = (layout: EditableLayout) =>
        renderHook(() => useLayoutEditor({ boardId: "home", isHome: true, canEdit: true, initial: layout, editing: true, setEditing: () => {}, gridRef: { current: null } })).result.current.device;
      expect(at(initial)).toBe("wide");
      expect(at({ ...initial, phone: [{ widget: "apps-1" }] })).toBe("phone");
    } finally {
      window.matchMedia = was;
    }
  });

  it("opens another board on the phone's view from there, that once", async () => {
    const open = () => renderHook(() => useLayoutEditor({ boardId: "home", isHome: true, canEdit: true, initial, editing: true, setEditing: () => {}, gridRef: { current: null } }));
    const first = open();
    act(() => first.result.current.setDevice("phone"));
    act(() => first.result.current.switchBoard());
    first.unmount();
    const next = open();
    await waitFor(() => expect(next.result.current.device).toBe("phone"));
    next.unmount();
    const after = open();
    await act(() => new Promise((done) => requestAnimationFrame(done)));
    expect(after.result.current.device).toBe("wide");
  });

  // A phone locked mid-save, say: stored, with the answer lost. Undo went
  // back to what was loaded, so nothing was sent and it said "Saved".
  it("sends an undo of a save that may have been stored though it failed", async () => {
    vi.useFakeTimers();
    const { result } = setup();
    vi.mocked(saveBoardLayout).mockRejectedValueOnce(new Error("lost"));
    act(() => result.current.setDevice("phone"));
    act(() => result.current.mutateSections(swap));
    await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
    act(() => result.current.undoLast());
    await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
    expect(vi.mocked(saveBoardLayout).mock.lastCall?.[1]).toEqual({ phone: null });
  });

  // Turned on its side, a phone is as wide as a small tablet, and the next
  // Hide was everyone's.
  it("stays on the screen it opened on as the window changes", async () => {
    const was = window.matchMedia;
    let px = 390;
    const heard = new Set<() => void>();
    window.matchMedia = ((query: string) => {
      const [, end, at] = /\((min|max)-width: ([\d.]+)rem\)/.exec(query) ?? [];
      return {
        media: query,
        get matches() {
          return end === "min" ? px >= Number(at) * 16 : px <= Number(at) * 16;
        },
        addEventListener: (_: string, f: () => void) => heard.add(f),
        removeEventListener: (_: string, f: () => void) => heard.delete(f),
      };
    }) as unknown as typeof window.matchMedia;
    try {
      const { result } = setup();
      expect(result.current.device).toBe("phone");
      await act(async () => void (await new Promise((r) => setTimeout(r, 40))));
      act(() => {
        px = 844;
        heard.forEach((f) => f());
      });
      expect(result.current.device).toBe("phone");
    } finally {
      window.matchMedia = was;
    }
  });
});

// Two editors open on one board: the second one's save undid the first's.
describe("useLayoutEditor, a board changed elsewhere (#1314)", () => {
  const change = (l: LayoutWidget[]) => ({ sections: l });
  const [notes, apps] = initial.sections;
  // Twice: what an answer changed here goes through a save's pause of its own.
  const settleSave = async () => {
    for (let i = 0; i < 2; i++) await act(async () => void (await vi.advanceTimersByTimeAsync(3000)));
  };
  const sent = () => vi.mocked(saveBoardLayout).mock.lastCall!;
  const ids = (l: EditableLayout) => l.sections.map((w) => w.id);
  beforeEach(() => void vi.useFakeTimers());

  it("says what it had with what it changed, each save after another", async () => {
    const { result } = setup();
    act(() => result.current.setWidgetSpan("notes-1", 20));
    await settleSave();
    const rows = [{ widget: "notes-1", span: 24, hidden: false }, { widget: "apps-1", span: 12, hidden: false }];
    expect(sent()[2]?.was).toEqual([{ sections: rows }]);
    act(() => result.current.undoLast());
    await settleSave();
    expect(sent()[1]).toEqual({ sections: rows });
    expect(sent()[2]?.was).toEqual([{ sections: [{ ...rows[0], span: 20 }, rows[1]] }]);
    // The spacing is no board's arrangement.
    act(() => result.current.setGap(16));
    await settleSave();
    expect(sent().slice(1)).toEqual([{ gap: 16 }, { pageWas: [{ scale: initial.scale, gap: initial.gap, topGap: initial.topGap }] }]);
  });

  it("says what a save that got no answer held too, as it may be stored", async () => {
    const { result } = setup();
    vi.mocked(saveBoardLayout).mockRejectedValueOnce(new Error("lost"));
    act(() => result.current.setWidgetSpan("notes-1", 20));
    await settleSave();
    act(() => result.current.setWidgetSpan("notes-1", 16));
    await settleSave();
    expect(sent()[2]?.was?.map((l) => l.sections[0].span)).toEqual([24, 20]);
    act(() => result.current.setWidgetSpan("notes-1", 12));
    await settleSave();
    expect(sent()[2]?.was?.map((l) => l.sections[0].span)).toEqual([16]);
  });

  it("takes in a change made elsewhere, which no step back undoes", async () => {
    const { result } = setup();
    // A card added there, and the other made wider: this one's was moved here.
    const added: LayoutWidget = { id: "clock-1", type: "clock", span: 8, hidden: false };
    const wide = { ...apps, span: 24 };
    vi.mocked(saveBoardLayout).mockResolvedValueOnce({ layout: change([{ ...notes, span: 20 }, added, wide]) });
    act(() => result.current.setWidgetSpan("notes-1", 20));
    await settleSave();
    expect(result.current.layout.sections).toEqual([{ ...notes, span: 20 }, added, wide]);
    expect(result.current.saveStatus).toBe("saved");
    expect(vi.mocked(saveBoardLayout)).toHaveBeenCalledTimes(1);
    act(() => result.current.undoLast());
    expect(result.current.layout.sections).toEqual([notes, added, wide]);
    expect(result.current.canUndo).toBe(false);
    act(() => result.current.redoLast());
    act(() => result.current.revertLayout());
    expect(result.current.layout.sections).toEqual([notes, added, wide]);
  });

  it("goes back no further than the change made elsewhere lets it", async () => {
    const { result } = setup();
    act(() => result.current.mutateSections((l) => [...l].reverse()));
    await settleSave();
    // Moved back there, and this one's size changed here since.
    vi.mocked(saveBoardLayout).mockResolvedValueOnce({ layout: change([{ ...notes, span: 20 }, apps]) });
    act(() => result.current.setWidgetSpan("notes-1", 20));
    await settleSave();
    expect(ids(result.current.layout)).toEqual(["notes-1", "apps-1"]);
    act(() => result.current.undoLast());
    expect(result.current.layout.sections).toEqual([notes, apps]);
    // Before the move here is before the one there.
    expect(result.current.canUndo).toBe(false);
  });

  it("leaves a card being dragged alone, and takes the change in with the next save", async () => {
    const { result } = setup();
    vi.mocked(saveBoardLayout).mockImplementationOnce(async () => {
      result.current.gesture.begin();
      return { layout: change([{ ...notes, span: 20 }, { ...apps, span: 24 }]) };
    });
    act(() => result.current.setWidgetSpan("notes-1", 20));
    await settleSave();
    expect(spanOf(result.current.layout, "apps-1")).toBe(12);
    act(() => result.current.setWidgetSpan("notes-1", 16));
    act(() => result.current.gesture.end());
    await settleSave();
    // Made to what this editor sent, so the other's change isn't undone by it.
    expect(sent()[2]?.was?.map((l) => l.sections.map((r) => r.span))).toEqual([[20, 12]]);
  });

  const refused = async () => {
    const hook = setup();
    const theirs = change([apps, { ...notes, span: 6 }]);
    vi.mocked(saveBoardLayout).mockResolvedValueOnce({ layout: theirs, refused: true });
    act(() => hook.result.current.setWidgetSpan("notes-1", 20));
    await settleSave();
    return { ...hook, theirs };
  };

  it("keeps a change that can't go beside the other's, unsaved, until one is chosen", async () => {
    const { result, setEditing } = await refused();
    expect([result.current.newer, result.current.saveStatus]).toEqual([true, "error"]);
    expect(spanOf(result.current.layout, "notes-1")).toBe(20);
    // Done would lose it.
    setEditing.mockClear();
    act(() => result.current.doneEditing());
    expect(setEditing).not.toHaveBeenCalled();
    // Taken back here, there's nothing to choose.
    act(() => result.current.undoLast());
    await settleSave();
    expect(result.current.newer).toBe(false);
    expect(ids(result.current.layout)).toEqual(["apps-1", "notes-1"]);
    act(() => result.current.doneEditing());
    expect(setEditing).toHaveBeenCalledWith(false);
  });

  it("shows the newer board, with the change one step back", async () => {
    const { result, theirs } = await refused();
    act(() => result.current.takeNewer());
    await settleSave();
    expect(result.current.layout.sections).toEqual(theirs.sections);
    expect([result.current.newer, result.current.saveStatus]).toEqual([false, "saved"]);
    expect(vi.mocked(saveBoardLayout)).toHaveBeenCalledTimes(1);
    act(() => result.current.undoLast());
    await settleSave();
    expect(sent()[1].sections?.map((r) => [r.widget, r.span])).toEqual([["notes-1", 20], ["apps-1", 12]]);
    // Made to the newer one, so it's stored over it.
    expect(sent()[2]?.was?.map((l) => l.sections.map((r) => r.span))).toEqual([[12, 6]]);
  });

  it("saves its own over the newer board when that's chosen", async () => {
    const { result } = await refused();
    await act(async () => result.current.keepMine());
    expect(sent()[1].sections?.map((r) => [r.widget, r.span])).toEqual([["notes-1", 20], ["apps-1", 12]]);
    expect(sent()[2]?.was?.map((l) => l.sections.map((r) => r.span))).toEqual([[12, 6]]);
    await settleSave();
    expect([result.current.newer, result.current.saveStatus]).toEqual([false, "saved"]);
    expect(vi.mocked(saveBoardLayout)).toHaveBeenCalledTimes(2);
    // Before the change here is the newer board.
    act(() => result.current.undoLast());
    expect(ids(result.current.layout)).toEqual(["apps-1", "notes-1"]);
  });

  // #1374: the site's scale and spacing were the later save's, with nothing
  // said.
  describe("and the site's scale and spacing with it", () => {
    const had = { scale: initial.scale, gap: initial.gap, topGap: initial.topGap };
    const page = (l: EditableLayout) => ({ scale: l.scale, gap: l.gap, topGap: l.topGap });

    it("takes in one changed elsewhere, which no step back undoes", async () => {
      const { result } = setup();
      const now = { ...had, gap: had.gap + 8, scale: 90 };
      vi.mocked(saveBoardLayout).mockResolvedValueOnce({ page: now });
      act(() => result.current.setGap(now.gap));
      await settleSave();
      expect(page(result.current.layout)).toEqual(now);
      expect(result.current.layout.sections).toEqual(initial.sections);
      expect(vi.mocked(saveBoardLayout)).toHaveBeenCalledTimes(1);
      act(() => result.current.undoLast());
      expect(page(result.current.layout)).toEqual({ ...had, scale: 90 });
    });

    const clash = async () => {
      const hook = setup();
      const now = { ...had, scale: 90 };
      vi.mocked(saveBoardLayout).mockResolvedValueOnce({ layout: change(initial.sections), page: now, refused: true });
      act(() => hook.result.current.setScale(110));
      act(() => hook.result.current.setGap(had.gap + 8));
      await settleSave();
      expect([hook.result.current.newer, hook.result.current.saveStatus]).toEqual([true, "error"]);
      expect(hook.result.current.layout.scale).toBe(110);
      return { ...hook, now };
    };

    it("shows the newer one when that's chosen, and saves what nobody else changed", async () => {
      const { result, now } = await clash();
      act(() => result.current.takeNewer());
      expect(page(result.current.layout)).toEqual({ ...now, gap: had.gap + 8 });
      await settleSave();
      expect(sent().slice(1)).toEqual([{ gap: had.gap + 8 }, { pageWas: [now] }]);
      act(() => result.current.undoLast());
      expect(result.current.layout.scale).toBe(110);
    });

    it("keeps the other's scale when a card's change is brought back", async () => {
      const { result } = setup();
      vi.mocked(saveBoardLayout).mockResolvedValueOnce({ layout: change([{ ...notes, span: 6 }, apps]), page: { ...had, scale: 90 }, refused: true });
      act(() => result.current.setWidgetSpan("notes-1", 20));
      await settleSave();
      act(() => result.current.takeNewer());
      act(() => result.current.undoLast());
      expect([spanOf(result.current.layout, "notes-1"), result.current.layout.scale]).toEqual([20, 90]);
      await settleSave();
      expect(sent()[1]).not.toHaveProperty("scale");
    });

    it("saves its own over it when that's chosen", async () => {
      const { result, now } = await clash();
      await act(async () => result.current.keepMine());
      expect(sent().slice(1)).toEqual([{ scale: 110, gap: had.gap + 8 }, { pageWas: [now] }]);
      await settleSave();
      expect([result.current.newer, result.current.saveStatus]).toEqual([false, "saved"]);
    });
  });

  it("saves its own when that's chosen while a later change's save is still out", async () => {
    const { result, theirs } = await refused();
    let answer = () => {};
    vi.mocked(saveBoardLayout).mockImplementationOnce(async () => {
      await new Promise<void>((done) => (answer = done));
      return { layout: theirs, refused: true };
    });
    act(() => result.current.setWidgetSpan("notes-1", 18));
    await act(async () => void (await vi.advanceTimersByTimeAsync(700)));
    await act(async () => result.current.keepMine());
    await act(async () => answer());
    await settleSave();
    expect([result.current.newer, result.current.saveStatus]).toEqual([false, "saved"]);
    expect(sent()[1].sections?.map((r) => [r.widget, r.span])).toEqual([["notes-1", 18], ["apps-1", 12]]);
    expect(sent()[2]?.was?.map((l) => l.sections.map((r) => r.span))).toEqual([[12, 6]]);
  });

  it("shows the newer board's own cards in the steps before it, too", async () => {
    const { result } = setup();
    // The other card was deleted there, and a clock made.
    const added: LayoutWidget = { id: "clock-1", type: "clock", span: 8, hidden: false };
    vi.mocked(saveBoardLayout).mockResolvedValueOnce({ layout: change([added, { ...notes, span: 6 }]), refused: true });
    act(() => result.current.setWidgetSpan("notes-1", 22));
    act(() => result.current.setWidgetSpan("notes-1", 20));
    await settleSave();
    act(() => result.current.takeNewer());
    for (const span of [20, 22]) {
      act(() => result.current.undoLast());
      expect(result.current.layout.sections).toEqual([{ ...notes, span }, { ...added, hidden: true }]);
    }
  });

  it("lets go of a selected card that was taken off the board there", async () => {
    const { result } = setup();
    act(() => result.current.select("notes-1"));
    act(() => result.current.toggleSelected("apps-1"));
    vi.mocked(saveBoardLayout).mockResolvedValueOnce({ layout: change([{ ...notes, span: 20 }, { ...apps, hidden: true }]) });
    act(() => result.current.setWidgetSpan("notes-1", 20));
    await settleSave();
    expect(result.current.selection).toEqual(["notes-1"]);
  });

  it("keeps the step before a card was put on the board, with cards moved elsewhere", async () => {
    const { result } = setup();
    act(() => result.current.mutateSections((l) => l.map((w) => (w.id === "apps-1" ? { ...w, hidden: true } : w))));
    await settleSave();
    act(() => result.current.mutateSections((l) => l.map((w) => (w.id === "apps-1" ? { ...w, hidden: false } : w)).reverse()));
    vi.mocked(saveBoardLayout).mockResolvedValueOnce({ layout: change([{ id: "clock-1", type: "clock", span: 8, hidden: false }, notes, apps]) });
    await settleSave();
    expect(ids(result.current.layout)).toEqual(["clock-1", "notes-1", "apps-1"]);
    act(() => result.current.undoLast());
    expect(result.current.layout.sections.map((w) => (w.hidden ? `-${w.id}` : w.id))).toEqual(["clock-1", "notes-1", "-apps-1"]);
  });
});

// Its card is on the server from the moment it's added, whatever becomes of
// where it was put.
describe("useLayoutEditor, reloaded just after a change (#1481)", () => {
  it("has the change its page was drawn without, and saves it saying what the board may be", async () => {
    vi.useFakeTimers();
    const first = setup();
    act(() => first.result.current.setGap(40));
    // Sent as the page goes, and never heard of.
    vi.mocked(saveBoardLayout).mockReturnValueOnce(new Promise(() => {}));
    window.dispatchEvent(new Event("pagehide"));
    await act(async () => {});
    expect(saveBoardLayout).toHaveBeenCalledTimes(1);
    const next = setup();
    expect(next.result.current.layout.gap).toBe(40);
    // It's no change of this page's to take back.
    expect(next.result.current.canUndo).toBe(false);
    expect(next.result.current.canRevert).toBe(false);
    await act(async () => void (await vi.advanceTimersByTimeAsync(700)));
    expect(saveBoardLayout).toHaveBeenCalledTimes(2);
    expect(vi.mocked(saveBoardLayout).mock.calls[1].slice(1)).toMatchObject([{ gap: 40 }, { pageWas: [{ gap: 32 }, { gap: 40 }] }]);
    // Heard of: the next page is as it's drawn.
    expect(setup().result.current.layout.gap).toBe(32);
  });

  // It waited for the first one's answer, and went with the page.
  it("has one made while another's save was on its way, and names each state the board may be in", async () => {
    vi.useFakeTimers();
    const { result } = setup();
    vi.mocked(saveBoardLayout).mockReturnValueOnce(new Promise(() => {}));
    act(() => result.current.setGap(40));
    await act(async () => void (await vi.advanceTimersByTimeAsync(700)));
    expect(saveBoardLayout).toHaveBeenCalledTimes(1);
    act(() => result.current.setGap(48));
    window.dispatchEvent(new Event("pagehide"));
    await act(async () => {});
    expect(saveBoardLayout).toHaveBeenCalledTimes(1);
    const next = setup();
    expect(next.result.current.layout.gap).toBe(48);
    await act(async () => void (await vi.advanceTimersByTimeAsync(700)));
    expect(vi.mocked(saveBoardLayout).mock.calls.at(-1)!.slice(1)).toMatchObject([{ gap: 48 }, { pageWas: [{ gap: 32 }, { gap: 40 }, { gap: 48 }] }]);
  });

  it("hasn't one that couldn't be saved, which the page said", async () => {
    vi.useFakeTimers();
    const { result } = setup();
    vi.mocked(saveBoardLayout).mockRejectedValueOnce(new Error("Failed to save layout"));
    act(() => result.current.setGap(40));
    await act(async () => void (await vi.advanceTimersByTimeAsync(700)));
    window.dispatchEvent(new Event("beforeunload"));
    await act(async () => {});
    expect(setup().result.current.layout.gap).toBe(32);
  });

  it("has it too when the save was heard of as the page went", async () => {
    vi.useFakeTimers();
    const { result } = setup();
    act(() => result.current.setGap(40));
    window.dispatchEvent(new Event("beforeunload"));
    await act(async () => {});
    expect(saveBoardLayout).toHaveBeenCalledTimes(1);
    expect(setup().result.current.layout.gap).toBe(40);
  });

  // Signed out just then: the next page showed it, and tried to save it.
  it("leaves it out for someone who can't edit, and has no more of it", async () => {
    vi.useFakeTimers();
    const { result } = setup();
    act(() => result.current.setGap(40));
    window.dispatchEvent(new Event("pagehide"));
    await act(async () => {});
    expect(saveBoardLayout).toHaveBeenCalledTimes(1);
    expect(setup(false).result.current.layout.gap).toBe(32);
    await act(async () => void (await vi.advanceTimersByTimeAsync(700)));
    expect(saveBoardLayout).toHaveBeenCalledTimes(1);
    expect(setup().result.current.layout.gap).toBe(32);
  });

  it("is as the page has it, once the save was heard of or refused", async () => {
    vi.useFakeTimers();
    for (const answer of [() => Promise.resolve({}), () => Promise.reject(new Error("Failed to save layout"))]) {
      const { result, unmount } = setup();
      vi.mocked(saveBoardLayout).mockImplementationOnce(answer);
      act(() => result.current.setGap(40));
      await act(async () => void (await vi.advanceTimersByTimeAsync(700)));
      unmount();
      expect(setup().result.current.layout.gap).toBe(32);
    }
  });
});

describe("useLayoutEditor, left without what couldn't be saved", () => {
  it("keeps a card added since, in the tray", async () => {
    const failed = () => vi.mocked(saveBoardLayout).mockRejectedValueOnce(new Error("lost"));
    failed();
    failed();
    const { result, setEditing } = setup();
    const card: LayoutWidget = { id: "notes-2", type: "notes", span: 12, hidden: false };
    act(() => result.current.adoptWidget({ ...card, hidden: true }));
    act(() => result.current.placeNew(card, "notes-1"));
    await waitFor(() => expect(result.current.saveStatus).toBe("error"), { timeout: 3000 });
    act(() => result.current.doneEditing());
    await waitFor(() => expect(result.current.unsaved).toBe(true), { timeout: 3000 });
    expect(setEditing).not.toHaveBeenCalled();
    act(() => result.current.leaveUnsaved());
    expect(setEditing).toHaveBeenLastCalledWith(false);
    expect(result.current.layout.sections.map((w) => `${w.id}${w.hidden ? " hidden" : ""}`)).toEqual(["notes-1", "apps-1", "notes-2 hidden"]);
  });
});
