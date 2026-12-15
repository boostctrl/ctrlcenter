import { describe, it, expect, vi, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useAccountSync } from "./useAccountSync";
import { signOut } from "@/lib/sign-out";
import { pageIsLeaving } from "@/lib/account-prefs-client";

// A review of the try-out's fixes: a merge or a conflict in the send that
// sign-out waits on asked for a load, at once on a page out of sight, while
// /api/logout was out; the provider's sign-out (#504) was lost, and the page
// could come back signed in.
describe("signing out", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    delete window.__ccAccountPrefs;
    localStorage.clear();
  });

  it("sends what's waiting, and goes on to the provider's sign-out without the page loading again under it", async () => {
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const reload = vi.fn();
    const location = { ...window.location, reload, href: "/account" };
    vi.stubGlobal("location", location);
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method ?? "GET"} ${url}`);
        if (url === "/api/logout") return Response.json({ ok: true, redirect: "https://id.example/logout" });
        return Response.json({ ok: true, conflicts: {}, merged: { "ctrlcenter:favorites": '["plex","mealie"]' }, changed: {} });
      })
    );
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    window.__ccAccountPrefs = { id: "sam", values: { "ctrlcenter:favorites": '["plex"]' }, state: "ok" };
    const { result } = renderHook(() => useAccountSync("sam"));
    localStorage.setItem("ctrlcenter:favorites", '["plex","jellyfin"]');
    act(() => result.current.changed());
    await act(() => signOut());
    expect(calls).toEqual(["PATCH /api/account/prefs", "POST /api/logout"]);
    expect(reload).not.toHaveBeenCalled();
    expect(location.href).toBe("https://id.example/logout");
    // Brought back from the browser's cache by Back, the page follows the
    // account again, and may load again on its own.
    expect(pageIsLeaving()).toBe(true);
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: false }));
    expect(pageIsLeaving()).toBe(true);
    window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
    expect(pageIsLeaving()).toBe(false);
  });
});
