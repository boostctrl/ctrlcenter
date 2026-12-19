import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SAVE_DELAY_MS, useItemEditor } from "./useItemEditor";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("../AdminContext", () => ({ useLeaveGuard: () => {} }));

type Draft = { name: string };

// #1093: leaving the page while a save is out kept what was typed after it
// started from ever being saved.
describe("useItemEditor, leaving with a save still out", () => {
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
    window.dispatchEvent(new Event("pagehide"));
    expect(calls).toEqual([{ draft: { name: "Plex 2" }, keepalive: true, leaving: true }]);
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

// The review of #1164: a rename typed while a new address was being saved
// waited for Save now too, held against the address before.
describe("useItemEditor, a held draft saved with more typed meanwhile", () => {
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
