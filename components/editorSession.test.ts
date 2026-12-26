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
