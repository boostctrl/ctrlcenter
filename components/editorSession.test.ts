// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from "vitest";
import type { EditorSession } from "./editorSession";
import type { EditableLayout } from "./useLayoutEditor";

const LAYOUT: EditableLayout = { sections: [{ id: "notes-1", type: "notes", span: 24, hidden: false }], scale: 1, gap: 16, topGap: 0 };
const SESSION: EditorSession = { entry: LAYOUT, undo: [LAYOUT], redo: [], selected: null, scroll: null };

// The module as a newly loaded page has it.
const page = async () => {
  vi.resetModules();
  return import("./editorSession");
};

beforeEach(() => window.sessionStorage.clear());

describe("the editor's kept Undo", () => {
  it("is taken up on the next page, left for a look as a visitor", async () => {
    (await page()).keepEditorSession("home", LAYOUT, { ...SESSION, scroll: 120 });
    expect((await page()).takeEditorSession("home", LAYOUT)?.scroll).toBe(120);
  });

  // #1389's review: kept for Just for me, a reload had it come back to an
  // editor opened long after Customize was closed.
  it("is for this page alone, kept for Just for me", async () => {
    const here = await page();
    here.keepEditorSession("home", LAYOUT, SESSION, { thisPage: true });
    expect(here.takeEditorSession("home", LAYOUT)).toEqual(SESSION);
    here.keepEditorSession("home", LAYOUT, SESSION, { thisPage: true });
    expect((await page()).takeEditorSession("home", LAYOUT)).toBeNull();
  });
});

// #1481: the page a quick reload got was drawn before the change was stored.
describe("a save still on its way as the page went", () => {
  const LATER: EditableLayout = { ...LAYOUT, gap: 32 };

  it("is taken up by the next page, drawn without it, once", async () => {
    (await page()).keepSent("home", [LAYOUT], LATER);
    const next = await page();
    expect(next.takeSent("home", LAYOUT)).toEqual({ layout: LATER, others: [] });
    expect(next.takeSent("home", LAYOUT)).toBeNull();
  });

  // A second change waiting as the page went overwrote what was sent before it.
  it("has every state the server may have had, over two saves as the page went", async () => {
    const { keepSent, takeSent, dropSent } = await page();
    const last: EditableLayout = { ...LATER, topGap: 8 };
    // The second is over the first, whether that one was heard of or not.
    for (const over of [LATER, LAYOUT])
      for (const [drawn, other] of [[LAYOUT, LATER], [LATER, LAYOUT]]) {
        keepSent("home", [LAYOUT], LATER);
        keepSent("home", [over], last);
        expect(takeSent("home", drawn)).toEqual({ layout: last, others: [other] });
      }
    // One heard of, or another board's, has no part in it.
    keepSent("home", [LAYOUT], LATER);
    dropSent();
    keepSent("home", [LATER], last);
    expect(takeSent("home", LAYOUT)).toBeNull();
    keepSent("media", [LAYOUT], LATER);
    keepSent("home", [LATER], last);
    expect(takeSent("home", LAYOUT)).toBeNull();
  });

  it("is let go of where the page has it, or a change made elsewhere, on another board and later on", async () => {
    const { keepSent, takeSent, dropSent } = await page();
    const taken = (board: string, drawn: EditableLayout) => {
      keepSent("home", [LAYOUT], LATER);
      return takeSent(board, drawn);
    };
    expect(taken("home", LATER)).toBeNull();
    expect(taken("home", { ...LAYOUT, topGap: 8 })).toBeNull();
    expect(taken("media", LAYOUT)).toBeNull();
    keepSent("home", [LAYOUT], LATER);
    dropSent();
    expect(takeSent("home", LAYOUT)).toBeNull();
    keepSent("home", [LAYOUT], LATER);
    vi.useFakeTimers({ now: Date.now() + 60_000 });
    expect(takeSent("home", LAYOUT)).toBeNull();
    vi.useRealTimers();
  });
});
