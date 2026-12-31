import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OPEN_AGAIN } from "@/lib/admin-search";
import { saveLine } from "./editorMachine";
import { SAVE_DELAY_MS, useItemEditor } from "./useItemEditor";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

vi.mock("../AdminContext", () => ({ useLeaveGuard: () => {} }));

type Draft = { name: string };

// #1093: leaving the page while a save is out kept what was typed after it
// started from ever being saved.
describe("useItemEditor, leaving with a save still out", () => {
  beforeEach(() => window.history.replaceState(null, "", "/admin/apps?edit=plex"));
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    let release: () => void = () => {};
    const calls: { draft: Draft; leaving?: boolean }[] = [];
    const save = vi.fn((_id: string, draft: Draft, opts?: { leaving?: boolean }) => {
      calls.push({ draft: { ...draft }, leaving: opts?.leaving });
      return calls.length === 1 ? new Promise<void>((r) => (release = r)) : Promise.resolve();
    });
    const hook = renderHook(() =>
      useItemEditor<Draft>({
        basePath: "/admin/apps",
        initialEdit: "plex",
        draftOf: () => ({ name: "Plex" }),
        stored: (d) => d,
        validate: () => null,
        save,
        add: async () => ({ id: "x" }),
      })
    );
    return { hook, calls, release: () => release() };
  };

  it("saves what was typed after the save went, once it's back", async () => {
    vi.useFakeTimers();
    const { hook, calls, release } = setup();
    act(() => hook.result.current.update({ name: "Plex 1" }));
    act(() => vi.advanceTimersByTime(SAVE_DELAY_MS));
    expect(calls).toEqual([{ draft: { name: "Plex 1" }, leaving: undefined }]);
    act(() => hook.result.current.update({ name: "Plex 2" }));
    hook.unmount();
    expect(calls).toHaveLength(1);
    await act(async () => release());
    expect(calls).toEqual([
      { draft: { name: "Plex 1" }, leaving: undefined },
      { draft: { name: "Plex 2" }, leaving: true },
    ]);
  });

  it("sends nothing more when nothing was typed after it", async () => {
    vi.useFakeTimers();
    const { hook, calls, release } = setup();
    act(() => hook.result.current.update({ name: "Plex 1" }));
    act(() => vi.advanceTimersByTime(SAVE_DELAY_MS));
    hook.unmount();
    await act(async () => release());
    expect(calls).toHaveLength(1);
  });
});

// #1164: a draft whose save asks "Confirm it's you" waits for Save now or
// Close, not a pause; closing the tab asks, as nothing can confirm then.
describe("useItemEditor, a held draft", () => {
  beforeEach(() => window.history.replaceState(null, "", "/admin/apps?edit=plex"));
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    const calls: { draft: Draft; leaving?: boolean; keepalive?: boolean }[] = [];
    const save = vi.fn(async (_id: string, draft: Draft, opts?: { leaving?: boolean; keepalive?: boolean }) => {
      calls.push({ draft: { ...draft }, ...opts });
    });
    const hook = renderHook(() =>
      useItemEditor<Draft>({
        basePath: "/admin/apps",
        initialEdit: "plex",
        draftOf: () => ({ name: "Plex" }),
        stored: (d) => d,
        validate: () => null,
        hold: (d) => (d.name.startsWith("New") ? "Saves when you press Save now." : null),
        save,
        add: async () => ({ id: "x" }),
      })
    );
    return { hook, calls };
  };

  it("isn't saved on a pause, and is on Save now", async () => {
    vi.useFakeTimers();
    const { hook, calls } = setup();
    act(() => hook.result.current.update({ name: "New Plex" }));
    act(() => vi.advanceTimersByTime(SAVE_DELAY_MS * 10));
    expect(calls).toEqual([]);
    expect(hook.result.current.state.held).toBe("Saves when you press Save now.");
    await act(async () => hook.result.current.saveNow());
    expect(calls).toEqual([{ draft: { name: "New Plex" } }]);
  });

  it("makes the browser ask before the tab closes, and sends nothing as it goes", () => {
    const { hook, calls } = setup();
    act(() => hook.result.current.update({ name: "New Plex" }));
    const asked = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(asked);
    expect(asked.defaultPrevented).toBe(true);
    window.dispatchEvent(new Event("pagehide"));
    expect(calls).toEqual([]);
    // Unheld, it's saved on the way out, and nothing's asked.
    act(() => hook.result.current.update({ name: "Plex 2" }));
    const quiet = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(quiet);
    expect(quiet.defaultPrevented).toBe(false);
    // Before the next page is asked for (#937), and once.
    expect(calls).toEqual([{ draft: { name: "Plex 2" }, keepalive: true, leaving: true }]);
    window.dispatchEvent(new Event("pagehide"));
    expect(calls).toHaveLength(1);
    // Changed again as the browser gave no such word, it goes as the page does.
    act(() => hook.result.current.update({ name: "Plex 3" }));
    window.dispatchEvent(new Event("pagehide"));
    expect(calls.at(-1)).toEqual({ draft: { name: "Plex 3" }, keepalive: true, leaving: true });
    // And back to one that was sent before, where the page stayed after all.
    act(() => hook.result.current.update({ name: "Plex 4" }));
    act(() => hook.result.current.update({ name: "Plex 3" }));
    window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
    expect(calls).toHaveLength(3);
    hook.unmount();
  });

  // #1179: opened straight from an address, Back left the page, and the held
  // change went from the next one, or was lost.
  it("makes Back close the editor here first, where it's saved, when opened from an address", async () => {
    window.history.replaceState(null, "", "/admin/view-as/sam");
    window.history.pushState(null, "", "/admin/apps?edit=plex");
    const before = window.history.length;
    const { hook, calls } = setup();
    act(() => hook.result.current.update({ name: "Plex 2" }));
    // Nothing held: Back still leaves at once (#958).
    expect(window.history.length).toBe(before);
    act(() => hook.result.current.update({ name: "New Plex" }));
    expect(window.history.length).toBe(before + 1);
    expect(window.location.search).toBe("?edit=plex");
    await act(async () => {
      window.history.back();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(window.location.pathname).toBe("/admin/apps");
    expect(window.location.search).toBe("");
    expect(hook.result.current.state.open).toBeNull();
    expect(calls).toEqual([{ draft: { name: "New Plex" } }]);
    hook.unmount();
  });

  // #1179's review: Back closed it, the save was called off, and the admin
  // kept editing: the next Back left the page, the change still held.
  it("closes it here again on the next Back once a close is called off", async () => {
    window.history.replaceState(null, "", "/admin/view-as/sam");
    window.history.pushState(null, "", "/admin/apps?edit=plex");
    let refuse = true;
    const sent: Draft[] = [];
    const hook = renderHook(() =>
      useItemEditor<Draft>({
        basePath: "/admin/apps",
        initialEdit: "plex",
        draftOf: () => ({ name: "Plex" }),
        stored: (d) => d,
        validate: () => null,
        hold: (d) => (d.name.startsWith("New") ? "Saves when you press Save now." : null),
        save: async (_id, draft) => {
          sent.push({ ...draft });
          if (refuse) throw new Error("Cancelled");
        },
        add: async () => ({ id: "x" }),
      })
    );
    act(() => hook.result.current.update({ name: "New Plex" }));
    const back = async () =>
      act(async () => {
        window.history.back();
        await new Promise((r) => setTimeout(r, 50));
      });
    await back();
    expect(hook.result.current.state.asking).not.toBeNull();
    act(() => hook.result.current.keepEditing());
    expect(window.location.search).toBe("?edit=plex");
    refuse = false;
    await back();
    expect(window.location.pathname).toBe("/admin/apps");
    expect(hook.result.current.state.open).toBeNull();
    expect(sent).toEqual([{ name: "New Plex" }, { name: "New Plex" }]);
    hook.unmount();
  });
});

// #1474: a pause partway through an address saved and checked that much of it.
describe("useItemEditor, a field saved once it's left", () => {
  beforeEach(() => window.history.replaceState(null, "", "/admin/apps?edit=plex"));
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    const calls: string[] = [];
    let release: (() => void) | null = null;
    const hook = renderHook(() =>
      useItemEditor<Draft>({
        basePath: "/admin/apps",
        initialEdit: "plex",
        draftOf: () => ({ name: "Plex" }),
        stored: (d) => d,
        validate: () => null,
        save: async (_id, draft) => {
          calls.push(draft.name);
          if (draft.name === "slow") await new Promise<void>((r) => (release = r));
        },
        add: async () => ({ id: "x" }),
      })
    );
    const type = (name: string) => act(() => hook.result.current.update({ name }, { typing: true }));
    const wait = () => act(async () => vi.advanceTimersByTimeAsync(SAVE_DELAY_MS * 3));
    return { hook, calls, type, wait, release: () => act(async () => release?.()) };
  };

  it("waits out any pause, says so, and goes once the field is left", async () => {
    vi.useFakeTimers();
    const { hook, calls, type, wait } = setup();
    type("192.168.1.2");
    await wait();
    expect(calls).toEqual([]);
    expect(saveLine(hook.result.current.state).text).toBe("Saves once you leave the field");
    type("192.168.1.20");
    act(() => hook.result.current.doneTyping());
    expect(saveLine(hook.result.current.state).text).toBe("Saving…");
    await wait();
    expect(calls).toEqual(["192.168.1.20"]);
    // Nothing typed since: leaving a field saves nothing.
    act(() => hook.result.current.doneTyping());
    await wait();
    expect(calls).toHaveLength(1);
  });

  it("is saved all the same by Save now, Close, and leaving the page", async () => {
    vi.useFakeTimers();
    const { hook, calls, type } = setup();
    type("a");
    await act(async () => hook.result.current.saveNow());
    type("b");
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(false);
    type("c");
    await act(async () => hook.result.current.requestClose());
    expect(calls).toEqual(["a", "b", "c"]);
    expect(hook.result.current.state.open).toBeNull();
  });

  it("isn't sent half typed by a save that comes back meanwhile", async () => {
    vi.useFakeTimers();
    const { hook, calls, type, wait, release } = setup();
    act(() => hook.result.current.update({ name: "slow" }));
    await wait();
    type("192.168.1.2");
    await release();
    await wait();
    expect(calls).toEqual(["slow"]);
    act(() => hook.result.current.doneTyping());
    await wait();
    expect(calls).toEqual(["slow", "192.168.1.2"]);
  });
});

// The review of #1164: a rename typed while a new address was being saved
// waited for Save now too, held against the address before.
describe("useItemEditor, a held draft saved with more typed meanwhile", () => {
  beforeEach(() => window.history.replaceState(null, "", "/admin/apps?edit=plex"));
  afterEach(() => vi.useRealTimers());

  type Site = { name: string; url: string };
  it("holds against what was just stored, so the rename goes on a pause", async () => {
    vi.useFakeTimers();
    let release: () => void = () => {};
    const calls: Site[] = [];
    const save = vi.fn((_id: string, draft: Site) => {
      calls.push({ ...draft });
      return calls.length === 1 ? new Promise<void>((r) => (release = r)) : Promise.resolve();
    });
    const hook = renderHook(() =>
      useItemEditor<Site>({
        basePath: "/admin/apps",
        initialEdit: "plex",
        draftOf: () => ({ name: "Plex", url: "http://old" }),
        stored: (d) => d,
        validate: () => null,
        hold: (d, saved) => (d.url !== saved.url ? "Saves when you press Save now." : null),
        save,
        add: async () => ({ id: "x" }),
      })
    );
    act(() => hook.result.current.update({ name: "Plex", url: "http://new" }));
    act(() => hook.result.current.saveNow());
    act(() => hook.result.current.update({ name: "Plex 2", url: "http://new" }));
    expect(hook.result.current.state.held).toBe("Saves when you press Save now.");
    await act(async () => release());
    expect(hook.result.current.state.held).toBeNull();
    act(() => vi.advanceTimersByTime(SAVE_DELAY_MS));
    expect(calls).toEqual([
      { name: "Plex", url: "http://new" },
      { name: "Plex 2", url: "http://new" },
    ]);
  });
});

// #875: a result of the admin's search for something on the page it's used
// from changed the address and opened nothing.
describe("useItemEditor, a link followed on its own page", () => {
  const frame = () => act(async () => void (await new Promise((r) => requestAnimationFrame(r))));
  const setup = (at: string, now = at) => {
    window.history.replaceState(null, "", now);
    const added = vi.fn(async () => ({ id: "x" }));
    const hook = renderHook(() =>
      useItemEditor<Draft>({
        basePath: "/admin/apps",
        initialEdit: new URLSearchParams(at.split("?")[1]).get("edit") ?? undefined,
        // As Integrations' page reads the service a link names (#1505).
        initialAdd: /add=named/.test(window.location.search) ? { seed: { name: "Named" } } : undefined,
        draftOf: (t) => ({ name: t.kind === "new" ? "" : t.id }),
        stored: (d) => d,
        validate: (d, t) => (t.kind === "item" && !d.name ? "It needs a name." : null),
        save: async () => {},
        add: added,
      })
    );
    const follow = async (to: string) => {
      window.history.pushState(null, "", to);
      hook.rerender();
      await frame();
    };
    return { hook, follow };
  };
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("opens the item it names, over none and over another", async () => {
    const { hook, follow } = setup("/admin/apps");
    expect(hook.result.current.state.open).toBeNull();
    await follow("/admin/apps?edit=plex");
    expect(hook.result.current.state.open).toEqual({ kind: "item", id: "plex" });
    expect(hook.result.current.draft).toEqual({ name: "plex" });
    await follow("/admin/apps?edit=sonarr&field=secret");
    expect(hook.result.current.state.open).toEqual({ kind: "item", id: "sonarr" });
    // The address keeps the item alone: the field was for landing on.
    expect(window.location.search).toBe("?edit=sonarr");
  });

  // "Apps" in the sidebar, or a group in the search, with an editor open: it
  // stayed open with nothing in the address, and the next one closed went
  // Back to it.
  it("closes for a link to the list, which is what it leaves behind", async () => {
    const back = vi.spyOn(window.history, "back").mockImplementation(() => {});
    const { hook, follow } = setup("/admin/apps");
    act(() => hook.result.current.requestOpen({ kind: "item", id: "plex" }));
    expect(window.location.search).toBe("?edit=plex");
    hook.rerender();
    await frame();
    await follow("/admin/apps");
    expect(hook.result.current.state.open).toBeNull();
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
  });

  // #1374: Back brings the page as it was first asked for, the item with it.
  it("opens what the address names as the page comes back, not what it was first opened on", () => {
    const back = (at: string) => setup("/admin/apps?edit=plex", at).hook.result.current.state.open;
    expect(back("/admin/apps?edit=plex")).toEqual({ kind: "item", id: "plex" });
    expect(back("/admin/apps")).toBeNull();
    expect(back("/admin/apps?edit=sonarr")).toEqual({ kind: "item", id: "sonarr" });
  });

  it("opens a new one for ?add=", async () => {
    const { hook, follow } = setup("/admin/apps");
    await follow("/admin/apps?add=1");
    expect(hook.result.current.state.open).toEqual({ kind: "new" });
  });

  // The router's own state went with the ?add=, and Back to the page left the
  // one before on the screen (#1349).
  it("keeps the entry one the router can go Back to as it tidies the address", () => {
    const next = { __NA: true };
    window.history.replaceState(next, "", "/admin/apps?add=1");
    const open = () =>
      renderHook(() =>
        useItemEditor<Draft>({ basePath: "/admin/apps", initialAdd: {}, draftOf: () => ({ name: "" }), stored: (d) => d, validate: () => null, save: async () => {}, add: async () => ({ id: "x" }) })
      );
    const first = open();
    expect(first.result.current.state.open).toEqual({ kind: "new" });
    expect(window.location.search).toBe("");
    expect(window.history.state).toEqual(next);
    first.unmount();
    // Back to it, the page as it was first asked for: the list.
    expect(open().result.current.state.open).toBeNull();
  });

  it("goes to the field, and the section, of the one already open", async () => {
    const editor = document.createElement("div");
    editor.dataset.inplaceEditor = "";
    editor.innerHTML = `<div data-editor-pane><input id="url"><input id="key" data-field="secret"></div>`;
    document.body.append(editor);
    // jsdom lays nothing out, and scrolls nothing.
    const scrolled = vi.fn();
    editor.querySelector<HTMLElement>("#key")!.scrollIntoView = scrolled;
    try {
      const { hook, follow } = setup("/admin/apps?edit=plex");
      await follow("/admin/apps?edit=plex&section=monitoring&field=secret");
      expect(hook.result.current.section).toBe("monitoring");
      expect(document.activeElement?.id).toBe("key");
      expect(scrolled).toHaveBeenCalled();
      expect(window.location.search).toBe("?edit=plex");
    } finally {
      editor.remove();
    }
  });

  // #1347: a row opened by touch put the keyboard in its first field, and
  // the screen's own came up over half the editor.
  it("leaves the fields alone when a saved one is opened by touch, but for one it's opened at", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" }));
    const editor = document.createElement("section");
    editor.dataset.inplaceEditor = "";
    editor.tabIndex = -1;
    editor.innerHTML = `<div data-editor-pane><input id="name"><input id="key" data-field="secret"></div>`;
    editor.querySelector<HTMLElement>("#key")!.scrollIntoView = () => {};
    editor.scrollIntoView = () => {};
    document.body.append(editor);
    try {
      const { hook, follow } = setup("/admin/apps");
      act(() => hook.result.current.requestOpen({ kind: "item", id: "plex" }));
      await frame();
      expect(document.activeElement).toBe(editor);
      await follow("/admin/apps?edit=sonarr&field=secret");
      expect(document.activeElement?.id).toBe("key");
      // A new one is there to be filled in.
      act(() => hook.result.current.requestOpen({ kind: "new" }));
      await frame();
      expect(document.activeElement?.id).toBe("name");
    } finally {
      editor.remove();
      vi.unstubAllGlobals();
    }
  });

  // Edit in a row's menu holds no row still, and is no link.
  it("starts on the editor, and not in its name, from its row or from a link (#1386)", async () => {
    const editor = document.createElement("section");
    editor.dataset.inplaceEditor = "";
    editor.tabIndex = -1;
    editor.innerHTML = `<div data-editor-pane><input id="name"></div>`;
    editor.scrollIntoView = () => {};
    document.body.append(editor);
    try {
      const { hook, follow } = setup("/admin/apps");
      act(() => hook.result.current.requestOpen({ kind: "item", id: "plex" }));
      await frame();
      expect(document.activeElement).toBe(editor);
      await follow("/admin/apps?edit=sonarr");
      expect(document.activeElement).toBe(editor);
    } finally {
      editor.remove();
    }
  });

  // The row's own entry and the link's named the same item: Close went back
  // to the first, which opened it again.
  it("closes at once after a link to the one a row had opened", async () => {
    const { hook, follow } = setup("/admin/apps");
    const back = vi.spyOn(window.history, "back");
    act(() => hook.result.current.requestOpen({ kind: "item", id: "plex" }));
    expect(window.location.search).toBe("?edit=plex");
    await follow("/admin/apps?edit=plex&field=secret");
    act(() => hook.result.current.requestClose());
    expect(hook.result.current.state.open).toBeNull();
    expect(back).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
    back.mockRestore();
  });

  // #1529's try-out: opened by a link, and another from its row, which left the
  // link's entry behind it: Close went Back to that, every time.
  it("closes one that a row opened after the one a link had", () => {
    const { hook } = setup("/admin/apps?edit=plex");
    const back = vi.spyOn(window.history, "back");
    act(() => hook.result.current.requestOpen({ kind: "item", id: "sonarr" }));
    expect(window.location.search).toBe("?edit=sonarr");
    act(() => hook.result.current.requestClose());
    expect(hook.result.current.state.open).toBeNull();
    expect(back).not.toHaveBeenCalled();
    expect(window.location.search).toBe("");
    back.mockRestore();
  });

  // The try-out's: chosen in the search while it's open, its address is the
  // page's own, so the page went to its top and stayed there.
  it("comes back into view when it's chosen again", async () => {
    const { hook } = setup("/admin/apps");
    act(() => hook.result.current.requestOpen({ kind: "item", id: "plex" }));
    const editor = document.createElement("div");
    editor.setAttribute("data-inplace-editor", "");
    editor.tabIndex = -1;
    editor.innerHTML = "<div data-editor-pane><input /></div>";
    editor.getBoundingClientRect = () => ({ top: 3300, bottom: 3900 }) as DOMRect;
    const shown = vi.fn();
    editor.scrollIntoView = shown;
    document.body.append(editor);
    await act(async () => {
      window.dispatchEvent(new Event(OPEN_AGAIN));
      await new Promise((r) => requestAnimationFrame(r));
    });
    expect(shown).toHaveBeenCalledWith({ behavior: "auto", block: "start" });
    // The editor has the keyboard, not its name, which the next key typed
    // changed (#1364).
    expect(document.activeElement).toBe(editor);
    editor.remove();
  });

  // Duplicate goes on to the copy once it's saved: by then another may be open.
  it("goes on from an item only while that's the one open", () => {
    const { hook } = setup("/admin/apps");
    act(() => hook.result.current.requestOpen({ kind: "item", id: "plex" }));
    act(() => hook.result.current.requestOpen({ kind: "item", id: "copy" }, { from: "sonarr", seed: { name: "A copy" } }));
    expect(hook.result.current.state.open).toEqual({ kind: "item", id: "plex" });
    act(() => hook.result.current.requestOpen({ kind: "item", id: "copy" }, { from: "plex", seed: { name: "A copy" } }));
    expect(hook.result.current.state.open).toEqual({ kind: "item", id: "copy" });
    expect(hook.result.current.draft).toEqual({ name: "A copy" });
    act(() => hook.result.current.requestClose());
    act(() => hook.result.current.requestOpen({ kind: "item", id: "copy" }, { from: "copy" }));
    expect(hook.result.current.state.open).toBeNull();
  });

  // The draft one was to open with stayed for whatever opened next.
  it("forgets the draft of one that Keep editing left unopened", async () => {
    const { hook } = setup("/admin/apps");
    act(() => hook.result.current.requestOpen({ kind: "item", id: "plex" }));
    act(() => hook.result.current.update({ name: "" }));
    act(() => hook.result.current.requestOpen({ kind: "item", id: "copy" }, { seed: { name: "A copy" } }));
    expect(hook.result.current.state.asking).not.toBeNull();
    act(() => hook.result.current.keepEditing());
    act(() => hook.result.current.update({ name: "plex" }));
    act(() => hook.result.current.requestClose());
    window.history.replaceState(null, "", "/admin/apps?edit=sonarr");
    act(() => void window.dispatchEvent(new PopStateEvent("popstate")));
    expect(hook.result.current.draft).toEqual({ name: "sonarr" });
  });

  it("opens a new one over one a row had opened, for good", async () => {
    const { hook, follow } = setup("/admin/apps");
    const back = vi.spyOn(window.history, "back");
    act(() => hook.result.current.requestOpen({ kind: "item", id: "plex" }));
    await follow("/admin/apps?add=1");
    expect(hook.result.current.state.open).toEqual({ kind: "new" });
    expect(back).not.toHaveBeenCalled();
    back.mockRestore();
  });

  // #1505: the search for Jellyfin, with a blank Connect a service open.
  it("starts a new one from what the link names, and one already open with nothing typed in it", async () => {
    const { hook, follow } = setup("/admin/apps");
    await follow("/admin/apps?add=named");
    expect(hook.result.current.draft).toEqual({ name: "Named" });
    act(() => hook.result.current.requestClose());
    await follow("/admin/apps?add=1");
    expect(hook.result.current.draft).toEqual({ name: "" });
    await follow("/admin/apps?add=named");
    expect(hook.result.current.draft).toEqual({ name: "Named" });
    // It's as it was opened, so leaving it asks nothing.
    expect(hook.result.current.state.dirty).toBe(false);
    act(() => hook.result.current.requestClose());
    expect(hook.result.current.state.open).toBeNull();
  });

  it("keeps what's typed in a new one when a link names another", async () => {
    const { hook, follow } = setup("/admin/apps");
    await follow("/admin/apps?add=1");
    act(() => hook.result.current.update({ name: "Typed" }));
    await follow("/admin/apps?add=named");
    expect(hook.result.current.draft).toEqual({ name: "Typed" });
  });

  it("leaves the open one alone when the address only caught up with it", async () => {
    const { hook, follow } = setup("/admin/apps?edit=plex");
    act(() => hook.result.current.update({ name: "Plex 2" }));
    await follow("/admin/apps?edit=plex");
    expect(hook.result.current.draft).toEqual({ name: "Plex 2" });
  });
});

// #1529's try-out: what a save had taken in was there, but not drawn yet, and a
// key pressed on the form as it was put the old name back, and saved it.
describe("useItemEditor, a save that takes in what was changed elsewhere", () => {
  type Item = { id: string; name: string; subtitle: string };
  type Form = Omit<Item, "id">;
  const says = (k: keyof Form) => ({ label: k, holds: [k], says: (d: Form) => d[k] });

  it("has it in the form before another key can be pressed", async () => {
    window.history.replaceState(null, "", "/admin/apps?edit=plex");
    const item: Item = { id: "plex", name: "Plex", subtitle: "" };
    let answer: (item: Item) => void = () => {};
    const sent = ({ name, subtitle }: Form) => ({ name, subtitle });
    const hook = renderHook(() =>
      useItemEditor<Form, Item>({
        basePath: "/admin/apps",
        initialEdit: "plex",
        draftOf: () => sent(item),
        stored: sent,
        validate: () => null,
        save: () => new Promise<Item>((r) => (answer = r)),
        shared: {
          fields: [
            { id: "name", keys: ["name"] },
            { id: "subtitle", keys: ["subtitle"] },
          ],
          form: { name: says("name"), subtitle: says("subtitle") },
          draftOf: sent,
          sent,
          itemOf: () => item,
          again: async () => item,
          onGone: () => {},
        },
        add: async () => ({ id: "x" }),
      })
    );
    act(() => hook.result.current.update({ ...hook.result.current.draft!, subtitle: "TV" }));
    act(() => hook.result.current.saveNow());
    await act(async () => {
      answer({ ...item, name: "Films", subtitle: "TV" });
      await new Promise((r) => setTimeout(r));
      // From the form as it's drawn, as a field's own change is.
      hook.result.current.update({ ...hook.result.current.draft!, subtitle: "TV and" });
    });
    expect(hook.result.current.draft).toEqual({ name: "Films", subtitle: "TV and" });
    window.history.replaceState(null, "", "/");
  });
});
