import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useAccountSync } from "./useAccountSync";
import { ACCOUNT_MARK_KEY, NOT_KEPT_KEY, OWN_PREFS_KEY, PENDING_KEY, VISITOR_KEY, type AccountPrefsBoot } from "@/lib/account-prefs-keys";
import { flushAccountPrefs, followAccountPrefs, keepOwnPrefsHere, keepsOwnPrefs, leavePage, sendPrefs } from "@/lib/account-prefs-client";
import { mergeDashboardPref } from "@/lib/account-prefs-merge";

// Sending a signed-in account's preferences back as they change (#637).
let sent: { method: string; values: Record<string, string | null> }[];
let status: number;
// What it has the page do: read this browser's copy again, and have the
// server draw the page again.
const show = vi.fn();
const redraw = vi.fn();
const useSync = (id: string | null) => useAccountSync(id, show, redraw);

beforeEach(() => {
  show.mockReset();
  redraw.mockReset();
  sent = [];
  status = 200;
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      sent.push({ method: init.method!, values: JSON.parse(String(init.body)).values });
      return status === 200 ? Response.json({ ok: true }) : Response.json({ error: "Too big to keep." }, { status });
    })
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete window.__ccAccountPrefs;
});

const boot = (b: Partial<AccountPrefsBoot>) => {
  window.__ccAccountPrefs = { id: "sam", values: null, state: "ok", ...b };
  // As the page-load script leaves it: this browser's copy is the account's.
  localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
};

describe("useAccountSync", () => {
  it("does nothing for a visitor", async () => {
    const { result } = renderHook(() => useSync(null));
    localStorage.setItem("ctrlcenter:theme", "dark");
    act(() => result.current.changed());
    await flushAccountPrefs();
    expect(sent).toEqual([]);
  });

  it("makes this browser's choices the account's when it had none", async () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ state: "upload" });
    renderHook(() => useSync("sam"));
    await vi.waitFor(() => expect(sent).toEqual([{ method: "PUT", values: { "ctrlcenter:theme": "dark" } }]));
  });

  it("sends only what changed, once things settle, and before sign-out", async () => {
    vi.useFakeTimers();
    localStorage.setItem("ctrlcenter:theme", "dark");
    localStorage.setItem("ctrlcenter:font", '{"dark":"inter"}');
    boot({ values: { "ctrlcenter:theme": "dark", "ctrlcenter:font": '{"dark":"inter"}' } });
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    localStorage.removeItem("ctrlcenter:font");
    act(() => result.current.changed());
    expect(sent).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(sent).toEqual([{ method: "PATCH", values: { "ctrlcenter:theme": "light", "ctrlcenter:font": null } }]);

    // A change sign-out catches before its timer goes off.
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    expect(sent.at(-1)).toEqual({ method: "PATCH", values: { "ctrlcenter:favorites": '["plex"]' } });
    expect(sent).toHaveLength(2);
  });

  it("says when a change is more than an account keeps", async () => {
    boot({ values: {} });
    const { result } = renderHook(() => useSync("sam"));
    status = 413;
    localStorage.setItem("ctrlcenter:themes", "[]");
    await act(() => flushAccountPrefs());
    expect(result.current.tooLarge).toBe("Too big to keep.");
  });
});

describe("a browser keeping its own look and settings (#1020)", () => {
  let reload: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
  });
  const pagehide = async () => {
    window.dispatchEvent(new Event("pagehide"));
    await act(() => Promise.resolve());
  };

  it("sends only the dashboard while it keeps its own", async () => {
    localStorage.setItem(OWN_PREFS_KEY, "sam");
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    boot({ state: "own", values: { "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["plex"]' } });
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem("ctrlcenter:density", "compact");
    localStorage.setItem("ctrlcenter:favorites", '["plex","nas"]');
    localStorage.setItem("ctrlcenter:dashboard", '{"hiddenApps":["nas"],"hiddenGroups":[]}');
    act(() => result.current.changed());
    expect(await flushAccountPrefs()).toBe("ok");
    expect(sent).toEqual([
      {
        method: "PATCH",
        values: { "ctrlcenter:favorites": '["plex","nas"]', "ctrlcenter:dashboard": '{"hiddenApps":["nas"],"hiddenGroups":[]}' },
      },
    ]);
  });

  it("sends what was changed here first, then brings back the browser's own, and none of them reach the account", async () => {
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    localStorage.setItem("ctrlcenter:dashboard", '{"start":"media"}');
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem(VISITOR_KEY, JSON.stringify({ "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["nas"]' }));
    boot({ values: { "ctrlcenter:theme": "light", "ctrlcenter:favorites": '["plex"]', "ctrlcenter:dashboard": '{"start":"media"}' } });
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem("ctrlcenter:density", "compact");
    act(() => result.current.changed());
    expect(await keepOwnPrefsHere("sam", "m1")).toBe("ok");
    expect(sent).toEqual([{ method: "PATCH", values: { "ctrlcenter:density": "compact" } }]);
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    expect(localStorage.getItem("ctrlcenter:density")).toBeNull();
    // The dashboard, favorites included, stays the account's.
    expect(localStorage.getItem("ctrlcenter:favorites")).toBe('["plex"]');
    expect(localStorage.getItem("ctrlcenter:dashboard")).toBe('{"start":"media"}');
    // Kept for signing out: whose this is, and the browser's own dashboard.
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBe("sam");
    expect(JSON.parse(localStorage.getItem(VISITOR_KEY)!)["ctrlcenter:favorites"]).toBe('["nas"]');
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    expect(keepsOwnPrefs("sam")).toBe(true);
    expect(keepsOwnPrefs("ana")).toBe(false);
    expect(reload).toHaveBeenCalled();

    // The page on its way out, and a late change, send none of it: the
    // try-out found the browser's look written over the account's.
    await pagehide();
    act(() => result.current.changed());
    expect(await flushAccountPrefs()).toBe("ok");
    expect(sent).toHaveLength(1);
  });

  it("shows the site's look, not the account's, when the browser had none of its own", async () => {
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem("ctrlcenter:prefs", '{"greetingName":"Phone Pat"}');
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem(VISITOR_KEY, "{}");
    expect(await keepOwnPrefsHere("sam", "m1")).toBe("ok");
    expect(localStorage.getItem("ctrlcenter:theme")).toBeNull();
    expect(localStorage.getItem("ctrlcenter:prefs")).toBeNull();
    expect(localStorage.getItem("ctrlcenter:favorites")).toBe('["plex"]');
    expect(keepsOwnPrefs("sam")).toBe(true);

    // Nor with no stash at all.
    localStorage.clear();
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    expect(await keepOwnPrefsHere("sam", "m1")).toBe("ok");
    expect(localStorage.getItem("ctrlcenter:theme")).toBeNull();
  });

  it("changes nothing when the account can't be reached, so nothing made here is lost", async () => {
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem(VISITOR_KEY, JSON.stringify({ "ctrlcenter:theme": "dark" }));
    boot({ values: { "ctrlcenter:theme": "light" } });
    const { result } = renderHook(() => useSync("sam"));
    status = 500;
    localStorage.setItem("ctrlcenter:density", "compact");
    act(() => result.current.changed());
    expect(await keepOwnPrefsHere("sam", "m1")).toBe("failed");
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    expect(localStorage.getItem("ctrlcenter:density")).toBe("compact");
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBe("sam");
    expect(keepsOwnPrefs("sam")).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  // A review of the try-out's fixes: a conflict or a merge in the send
  // before the switch loaded the page before the switch was written.
  it("shows nothing of the account's while the switch is being made, and does again when it couldn't be", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const switched: (string | null)[] = [];
    reload.mockImplementation(() => switched.push(localStorage.getItem(OWN_PREFS_KEY)));
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    boot({ values: { "ctrlcenter:theme": "light" } });
    const { result } = renderHook(() => useSync("sam"));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, conflicts: { "ctrlcenter:density": "cozy" } })));
    localStorage.setItem("ctrlcenter:density", "compact");
    act(() => result.current.changed());
    expect(await keepOwnPrefsHere("sam", "m1")).toBe("ok");
    // Once, as the switch loads it, with the switch written.
    expect(switched).toEqual(["sam"]);
    expect(show).not.toHaveBeenCalled();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "down" }, { status: 503 })));
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    act(() => result.current.changed());
    expect(await followAccountPrefs()).toBe("failed");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, conflicts: { "ctrlcenter:favorites": "[]" } })));
    await act(() => flushAccountPrefs());
    expect(show).toHaveBeenCalled();
    expect(localStorage.getItem("ctrlcenter:favorites")).toBe("[]");
    expect(switched).toEqual(["sam"]);
    hidden.mockRestore();
  });

  it("follows the account again, keeping this browser's look as it is now for signing out", async () => {
    localStorage.setItem(OWN_PREFS_KEY, "sam");
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem(VISITOR_KEY, JSON.stringify({ "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["nas"]' }));
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    boot({ state: "own", values: { "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["plex"]' } });
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem("ctrlcenter:favorites", '["plex","nas"]');
    act(() => result.current.changed());
    expect(await followAccountPrefs()).toBe("ok");
    // The dashboard change went first; the browser's look didn't.
    expect(sent).toEqual([{ method: "PATCH", values: { "ctrlcenter:favorites": '["plex","nas"]' } }]);
    expect(keepsOwnPrefs("sam")).toBe(false);
    expect(JSON.parse(localStorage.getItem(VISITOR_KEY)!)).toEqual({ "ctrlcenter:theme": "light", "ctrlcenter:favorites": '["nas"]' });
    expect(reload).toHaveBeenCalled();
    await pagehide();
    expect(sent).toHaveLength(1);
  });

  it("stops a page in another tab sending the look once this browser switches, but not the dashboard", async () => {
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    boot({ values: { "ctrlcenter:theme": "light", "ctrlcenter:favorites": '["plex"]' } });
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem(OWN_PREFS_KEY, "sam");
    localStorage.setItem("ctrlcenter:theme", "dark");
    act(() => result.current.changed());
    await pagehide();
    expect(await flushAccountPrefs()).toBe("ok");
    expect(sent).toEqual([]);
    // The dashboard follows the account either way.
    localStorage.setItem("ctrlcenter:favorites", '["plex","nas"]');
    act(() => result.current.changed());
    expect(await flushAccountPrefs()).toBe("ok");
    expect(sent).toEqual([{ method: "PATCH", values: { "ctrlcenter:favorites": '["plex","nas"]' } }]);
  });

  it("leaves what's here when the account's copy wasn't brought, as it's this browser's own", async () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    expect(await keepOwnPrefsHere("sam", "m1")).toBe("ok");
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    expect(keepsOwnPrefs("sam")).toBe(true);
  });

  it("keeps a dashboard change the account hasn't confirmed pending across the switch", async () => {
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem(VISITOR_KEY, "{}");
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:dashboard", "ctrlcenter:theme"] }));
    status = 413;
    expect(await keepOwnPrefsHere("sam", "m1")).toBe("ok");
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)!)).toMatchObject({ id: "sam", keys: ["ctrlcenter:dashboard"] });
  });
});

describe("saying where its changes stand (#1022)", () => {
  it("is saving while a change is on its way, saved once the account has it, and not when it couldn't be", async () => {
    vi.useFakeTimers();
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ values: { "ctrlcenter:theme": "dark" } });
    const { result } = renderHook(() => useSync("sam"));
    expect(result.current.state).toBe("saved");
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    expect(result.current.state).toBe("saving");
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.state).toBe("saved");

    status = 500;
    localStorage.setItem("ctrlcenter:theme", "dawn");
    act(() => result.current.changed());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.state).toBe("unsent");
    // Left open, it's tried again: soon, as most failures are a blip or a
    // restart (#1110), then every half minute.
    const tries = sent.length;
    await act(() => vi.advanceTimersByTimeAsync(5_100));
    expect(sent.length).toBe(tries + 1);
    await act(() => vi.advanceTimersByTimeAsync(15_100));
    expect(sent.length).toBe(tries + 2);
    await act(() => vi.advanceTimersByTimeAsync(29_000));
    expect(sent.length).toBe(tries + 2);
    await act(() => vi.advanceTimersByTimeAsync(1_100));
    expect(sent.length).toBe(tries + 3);
    expect(result.current.state).toBe("unsent");
    // Back online, it goes.
    status = 200;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(sent.at(-1)).toEqual({ method: "PATCH", values: { "ctrlcenter:theme": "dawn" } });
    expect(result.current.state).toBe("saved");

    status = 413;
    localStorage.setItem("ctrlcenter:themes", "[]");
    await act(() => flushAccountPrefs());
    expect(result.current.state).toBe("too-large");
  });

  it("says it's signed out, and stops trying, when the session's over", async () => {
    vi.useFakeTimers();
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ values: { "ctrlcenter:theme": "dark" } });
    const { result } = renderHook(() => useSync("sam"));
    status = 401;
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.state).toBe("signed-out");
    const tries = sent.length;
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(sent.length).toBe(tries);
  });

  // #1024: a page left open sent its waiting change over a newer one.
  it("sends a change that waited with what it was changed from, and shows the account's when that has a newer one", async () => {
    let answer: () => Response = () => Response.json({ error: "down" }, { status: 503 });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        sent.push({ method: init.method!, values: body.values, base: body.base } as (typeof sent)[number]);
        return answer();
      })
    );
    localStorage.setItem("ctrlcenter:theme", "dark");
    localStorage.setItem("ctrlcenter:font", "inter");
    boot({ values: { "ctrlcenter:theme": "dark", "ctrlcenter:font": "inter" } });
    const { result } = renderHook(() => useSync("sam"));
    // A fresh change goes as one: the latest made wins.
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem("ctrlcenter:font", "mono");
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    expect(sent[0]).toMatchObject({ values: { "ctrlcenter:theme": "light", "ctrlcenter:font": "mono" } });
    expect((sent[0] as { base?: unknown }).base).toBeUndefined();
    expect(result.current.state).toBe("unsent");

    // It failed, so it waited: tried again, it says what it was changed from.
    answer = () => Response.json({ ok: true, conflicts: { "ctrlcenter:theme": "dawn" } });
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(sent[1]).toMatchObject({ base: { "ctrlcenter:theme": "dark", "ctrlcenter:font": "inter" } });
    // The account's is here now, and shown in place (#1110); the other was
    // made, and nothing waits.
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dawn");
    expect(localStorage.getItem("ctrlcenter:font")).toBe("mono");
    expect(show).toHaveBeenCalled();
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    expect(result.current.state).toBe("replaced");
    expect(result.current.replaced).toEqual(["ctrlcenter:theme"]);
    // Nor is it sent back as a change of this browser's.
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    expect(sent).toHaveLength(2);
    expect(result.current.state).toBe("replaced");
  });

  // #1110: Motion still showed "As themed" pressed right above the line
  // saying another device's was kept, for a minute and more.
  it("shows another device's change at once after Save now, with no load under the hand that pressed", async () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    let down = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (!init?.method || init.method === "GET") return Response.json({ values: { "ctrlcenter:theme": "dawn" } });
        return down ? Response.json({ error: "down" }, { status: 503 }) : Response.json({ ok: true, conflicts: { "ctrlcenter:theme": "dawn" } });
      })
    );
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ values: { "ctrlcenter:theme": "dark" } });
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    down = false;
    document.dispatchEvent(new Event("pointerdown"));
    expect(await act(() => flushAccountPrefs())).toBe("ok");
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dawn");
    expect(show).toHaveBeenCalledTimes(1);
    expect(result.current.state).toBe("replaced");
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
    expect(reload).not.toHaveBeenCalled();
    // The theme isn't drawn by the server: the page isn't drawn again for it.
    expect(redraw).not.toHaveBeenCalled();
  });

  // #1043: so My account can say which section a change is waiting in.
  it("says which keys are still to reach the account, and which are kept here as too big", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const values = JSON.parse(String(init.body)).values;
        if ("ctrlcenter:themes" in values) return Response.json({ error: "Too big to keep." }, { status: 413 });
        return status === 200 ? Response.json({ ok: true }) : Response.json({ error: "down" }, { status });
      })
    );
    boot({ values: {} });
    const { result } = renderHook(() => useSync("sam"));
    expect(result.current.waiting).toEqual({ keys: [], kept: [] });
    status = 503;
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    await act(() => flushAccountPrefs());
    expect(result.current.state).toBe("unsent");
    expect(result.current.waiting).toEqual({ keys: ["ctrlcenter:favorites"], kept: [] });
    status = 200;
    localStorage.setItem("ctrlcenter:themes", "x".repeat(5000));
    await act(() => flushAccountPrefs());
    expect(result.current.waiting).toEqual({ keys: ["ctrlcenter:themes"], kept: ["ctrlcenter:themes"] });
  });

  it("says a change made here was left for another device's, after loading, until the next change once it's been read", async () => {
    vi.useFakeTimers();
    boot({ values: {}, replaced: true, replacedKeys: ["ctrlcenter:density"] });
    const { result } = renderHook(() => useSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(10));
    // My account has it in sight.
    act(() => result.current.seeNotKept());
    expect(result.current.state).toBe("replaced");
    // Which, for the page to name it.
    expect(result.current.replaced).toEqual(["ctrlcenter:density"]);
    // A send with nothing in it, as the page settles, doesn't end it.
    act(() => result.current.changed());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.state).toBe("replaced");
    // A change does.
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.state).toBe("saved");
  });

  // The try-out saw "Saved" when a sign-in proxy answered with its own page.
  it("isn't saved when the answer isn't the account's", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>Sign in</html>", { status: 200, headers: { "Content-Type": "text/html" } })));
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ values: { "ctrlcenter:theme": "dark" } });
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    expect(await act(() => flushAccountPrefs())).toBe("failed");
    expect(result.current.state).toBe("unsent");
  });

  // #1053: the refused value went again, and the message showed again, on every load.
  it("remembers a value too big to keep, and doesn't send it or say so again until it changes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const values = JSON.parse(String(init.body)).values as Record<string, string | null>;
        sent.push({ method: init.method!, values });
        return "ctrlcenter:themes" in values ? Response.json({ error: "Your choices come to 400 KB." }, { status: 413 }) : Response.json({ ok: true });
      })
    );
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ values: { "ctrlcenter:theme": "dark" } });
    const first = renderHook(() => useSync("sam"));
    localStorage.setItem("ctrlcenter:themes", "x".repeat(1000));
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => first.result.current.changed());
    await act(() => flushAccountPrefs());
    expect(first.result.current.showTooLarge).toBe(true);
    expect(sent.at(-1)!.values).toEqual({ "ctrlcenter:theme": "light" });
    first.unmount();

    // The next page: as it was, so not sent, and not said again but on My account.
    sent = [];
    boot({ values: { "ctrlcenter:theme": "light" } });
    const next = renderHook(() => useSync("sam"));
    await act(() => Promise.resolve());
    expect(next.result.current.state).toBe("too-large");
    expect(next.result.current.tooLarge).toBe("Your choices come to 400 KB.");
    expect(next.result.current.showTooLarge).toBe(false);
    localStorage.setItem("ctrlcenter:density", "compact");
    act(() => next.result.current.changed());
    await act(() => flushAccountPrefs());
    expect(sent).toEqual([{ method: "PATCH", values: { "ctrlcenter:density": "compact" } }]);
  });

  // #1059: a screen reader heard "Saving…" and "Not saved…" twice a minute.
  it("says nothing new while it tries again, until it goes", async () => {
    vi.useFakeTimers();
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ values: { "ctrlcenter:theme": "dark" } });
    const seen: string[] = [];
    const { result } = renderHook(() => {
      const now = useSync("sam");
      if (seen.at(-1) !== now.state) seen.push(now.state);
      return now;
    });
    status = 500;
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.state).toBe("unsent");
    const before = seen.length;
    await act(() => vi.advanceTimersByTimeAsync(65_000));
    expect(seen.slice(before)).toEqual([]);
    status = 200;
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(seen.slice(before)).toEqual(["saved"]);
  });

  // #1060: a proxy's own 413 read as the account being full.
  it("tells a proxy's refusal as too big from the account's", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>413 Request Entity Too Large</html>", { status: 413 })));
    expect((await sendPrefs("PATCH", { "ctrlcenter:theme": "light" })).message).toMatch(/a proxy in front of CtrlCenter/);
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "Your choices come to 300 KB." }, { status: 413 })));
    expect((await sendPrefs("PATCH", { "ctrlcenter:theme": "light" })).message).toBe("Your choices come to 300 KB.");
  });

  it("is off when the page didn't bring the account's copy", async () => {
    const { result } = renderHook(() => useSync("sam"));
    await vi.waitFor(() => expect(result.current.state).toBe("off"));
  });

  it("keeps a change made while the account takes this browser's choices", async () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ state: "upload" });
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem("ctrlcenter:font", '{"dark":"mono"}');
    act(() => result.current.changed());
    await vi.waitFor(() => expect(sent[0]?.method).toBe("PUT"));
    await act(() => Promise.resolve());
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)!).keys).toEqual(["ctrlcenter:font"]);
  });

  it("isn't saved when the account couldn't take this browser's choices", async () => {
    status = 500;
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ state: "upload" });
    const { result } = renderHook(() => useSync("sam"));
    await vi.waitFor(() => expect(result.current.state).toBe("unsent"));
  });
});

// A review of the try-out's fixes: the notice the page-load script gave
// went to "Saved" as the merge it made was sent; and after a send's merge
// left a start board out, the next change said "Saved".
describe("saying a change made here wasn't kept, until it's been read", () => {
  const DASH = "ctrlcenter:dashboard";
  const board = (d: Record<string, unknown>) => JSON.stringify({ hiddenApps: [], hiddenGroups: [], ...d });
  type Body = { values: Record<string, string | null>; base?: Record<string, string | null>; at?: Record<string, number> };
  let bodies: Body[];
  let answer: (b: Body) => Response;
  beforeEach(() => {
    bodies = [];
    vi.stubGlobal("location", { ...window.location, reload: vi.fn() });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (!init?.method || init.method === "GET") return Response.json({ values: {} });
        const b = JSON.parse(String(init.body)) as Body;
        bodies.push(b);
        return answer(b);
      })
    );
    answer = () => Response.json({ ok: true, changed: {} });
  });

  it("keeps the load's notice through the send of what it merged, and ends it with a change made here", async () => {
    // A closed tab hid the NAS and started on Media offline; a phone chose
    // Kitchen. The load merged them, kept Kitchen, and said so.
    const merged = board({ hiddenApps: ["nas"], start: "kitchen" });
    localStorage.setItem(DASH, merged);
    localStorage.setItem("ctrlcenter:density", "comfortable");
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: [DASH], base: { [DASH]: board({ start: "kitchen" }) }, at: { [DASH]: 200 } }));
    boot({ values: { [DASH]: board({ start: "kitchen" }), "ctrlcenter:density": "comfortable" }, changed: { [DASH]: 200 }, replaced: true, replacedKeys: [DASH] });
    // The merge's send, held on its way.
    let answered: () => void = () => {};
    const out = new Promise<void>((r) => (answered = r));
    vi.mocked(fetch).mockImplementationOnce(async (_url, init) => {
      await out;
      const b = JSON.parse(String(init!.body)) as Body;
      bodies.push(b);
      return answer(b);
    });
    const { result } = renderHook(() => useSync("sam"));
    // On its way, it's saving, with what wasn't kept: not "Saved".
    await vi.waitFor(() => expect(result.current.state).toBe("saving"));
    expect(result.current.replaced).toEqual([DASH]);
    answered();
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    await act(() => Promise.resolve());
    expect(bodies[0].values).toEqual({ [DASH]: merged });
    expect(result.current.state).toBe("replaced");
    expect(result.current.replaced).toEqual([DASH]);
    // A send as the page settles, with nothing in it, doesn't end it either.
    await act(() => flushAccountPrefs());
    expect(result.current.state).toBe("replaced");
    // A change made here does, once My account has shown it.
    act(() => result.current.seeNotKept());
    localStorage.setItem("ctrlcenter:density", "compact");
    act(() => result.current.changed());
    expect(result.current.state).toBe("saving");
    await act(() => flushAccountPrefs());
    expect(result.current.state).toBe("saved");
    expect(result.current.replaced).toBeNull();
  });

  it("names each change that wasn't kept, one found as the page loaded and one as what waited was sent", async () => {
    const MOTION = "ctrlcenter:motion";
    localStorage.setItem(MOTION, "reduce");
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: [MOTION], base: { [MOTION]: "theme" }, at: {} }));
    answer = () => Response.json({ ok: true, conflicts: { [MOTION]: "full" }, changed: {} });
    boot({ values: { [MOTION]: "theme" }, replaced: true, replacedKeys: ["ctrlcenter:density"] });
    const { result } = renderHook(() => useSync("sam"));
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    await act(() => Promise.resolve());
    expect(result.current.state).toBe("replaced");
    expect(result.current.replaced).toEqual(["ctrlcenter:density", MOTION]);
  });

  it("keeps saying a start board a merge left out wasn't kept, through other changes, until it's changed here", async () => {
    localStorage.setItem(DASH, board({ start: "home" }));
    localStorage.setItem("ctrlcenter:density", "comfortable");
    boot({ values: { [DASH]: board({ start: "home" }), "ctrlcenter:density": "comfortable" }, changed: { [DASH]: 100, "ctrlcenter:density": 100 } });
    const { result } = renderHook(() => useSync("sam"));
    // Media chosen offline; the phone chose Kitchen meanwhile.
    answer = () => Response.json({ error: "down" }, { status: 503 });
    localStorage.setItem(DASH, board({ start: "media" }));
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    const kitchen = board({ start: "kitchen" });
    answer = (b) =>
      DASH in b.values
        ? Response.json({ ok: true, conflicts: {}, merged: { [DASH]: kitchen }, replaced: b.base?.[DASH] === board({ start: "home" }) ? [DASH] : [], changed: { [DASH]: 300 } })
        : Response.json({ ok: true, changed: {} });
    await act(() => flushAccountPrefs());
    expect(result.current.state).toBe("replaced");
    expect(result.current.replacedChoices).toEqual({ start: "kitchen" });
    expect(localStorage.getItem(DASH)).toBe(kitchen);
    // Density changed here, before My account has shown it: on its way, it's
    // saving, Save now and all, what wasn't kept still named: "replaced" read
    // "Saved to your account" with nothing sent.
    localStorage.setItem("ctrlcenter:density", "compact");
    act(() => result.current.changed());
    expect(result.current.state).toBe("saving");
    expect(result.current.replaced).toEqual([DASH]);
    await act(() => flushAccountPrefs());
    expect(bodies.at(-1)!.values).toEqual({ "ctrlcenter:density": "compact" });
    expect(result.current.state).toBe("replaced");
    // An app hidden here changes the dashboard, not its start board: still
    // said.
    answer = () => Response.json({ ok: true, changed: {} });
    localStorage.setItem(DASH, board({ start: "kitchen", hiddenApps: ["nas"] }));
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    expect(result.current.state).toBe("replaced");
    expect(result.current.replaced).toEqual([DASH]);
    // A start board chosen here again: that's the answer to it.
    localStorage.setItem(DASH, board({ start: "media", hiddenApps: ["nas"] }));
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    expect(result.current.state).toBe("saved");
    expect(result.current.replaced).toBeNull();
  });

  // #1110: one found as the home page loaded was gone by My account.
  it("keeps it for the next page until My account has shown it, and Got it puts it away", async () => {
    boot({ values: {}, replaced: true, replacedKeys: [DASH], replacedChoices: { start: "kitchen" } });
    const home = renderHook(() => useSync("sam"));
    await vi.waitFor(() => expect(home.result.current.state).toBe("replaced"));
    expect(home.result.current.replacedSeen).toBe(false);
    home.unmount();
    // My account, opened after.
    boot({ values: {} });
    const account = renderHook(() => useSync("sam"));
    await vi.waitFor(() => expect(account.result.current.state).toBe("replaced"));
    expect(account.result.current.replaced).toEqual([DASH]);
    expect(account.result.current.replacedChoices).toEqual({ start: "kitchen" });
    act(() => account.result.current.seeNotKept());
    // Read: still there to read again, and no other page says it.
    expect(account.result.current.replacedSeen).toBe(true);
    expect(account.result.current.state).toBe("replaced");
    expect(localStorage.getItem(NOT_KEPT_KEY)).toBeNull();
    act(() => account.result.current.dismissNotKept());
    expect(account.result.current.state).toBe("saved");
    expect(account.result.current.replaced).toBeNull();
    account.unmount();
    // Another account's in this browser says nothing of it.
    localStorage.setItem(NOT_KEPT_KEY, JSON.stringify({ id: "ana", keys: [DASH] }));
    const again = renderHook(() => useSync("sam"));
    await vi.waitFor(() => expect(again.result.current.state).toBe("saved"));
  });

  // #1110: units and time zone are one value, so the page could only say
  // "Preferences".
  it("names which of the preferences weren't kept, and says nothing when what was changed here is what the account has", async () => {
    const PREFS = "ctrlcenter:prefs";
    const text = (o: Record<string, unknown>) => JSON.stringify(o);
    localStorage.setItem(PREFS, text({ timezone: "Europe/Paris" }));
    boot({ values: { [PREFS]: text({ timezone: "Europe/Paris" }) } });
    const { result } = renderHook(() => useSync("sam"));
    answer = () => Response.json({ error: "down" }, { status: 503 });
    localStorage.setItem(PREFS, text({ timezone: "Europe/Paris", units: "metric" }));
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    // The phone changed the clock.
    answer = () => Response.json({ ok: true, conflicts: { [PREFS]: text({ timezone: "Europe/Paris", timeFormat: "24h" }) } });
    await act(() => flushAccountPrefs());
    expect(result.current.replaced).toEqual([PREFS]);
    expect(result.current.replacedChoices).toEqual({ prefs: ["units"] });
    act(() => result.current.dismissNotKept());
    // Units again, offline; the phone chose the same, and a zone.
    answer = () => Response.json({ error: "down" }, { status: 503 });
    localStorage.setItem(PREFS, text({ timezone: "Europe/Paris", timeFormat: "24h", units: "metric" }));
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    const phone = text({ timezone: "Asia/Tokyo", timeFormat: "24h", units: "metric" });
    answer = () => Response.json({ ok: true, conflicts: { [PREFS]: phone } });
    await act(() => flushAccountPrefs());
    expect(localStorage.getItem(PREFS)).toBe(phone);
    expect(result.current.state).toBe("saved");
    expect(result.current.replaced).toBeNull();
  });
});

describe("in step with the account, whatever the page does (#654)", () => {
  const pending = () => JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null");

  it("marks a change pending at once, and clears it once the account has it", async () => {
    vi.useFakeTimers();
    boot({ values: { "ctrlcenter:theme": "dark" } });
    localStorage.setItem("ctrlcenter:theme", "dark");
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    // Before its send: a reload now keeps it.
    // With what the account held when it was changed here (#1024).
    expect(pending()).toEqual({ id: "sam", keys: ["ctrlcenter:theme"], base: { "ctrlcenter:theme": "dark" }, at: {} });
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(sent).toEqual([{ method: "PATCH", values: { "ctrlcenter:theme": "light" } }]);
    expect(pending()).toBeNull();
  });

  it("sends what an earlier page left unconfirmed", async () => {
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme"] }));
    boot({ values: { "ctrlcenter:theme": "dark" } });
    renderHook(() => useSync("sam"));
    await vi.waitFor(() => expect(sent).toEqual([{ method: "PATCH", values: { "ctrlcenter:theme": "light" } }]));
  });

  it("sends one change at a time, in the order they were made", async () => {
    const answers: (() => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init: RequestInit) => {
        sent.push({ method: init.method!, values: JSON.parse(String(init.body)).values });
        return new Promise<Response>((resolve) => answers.push(() => resolve(Response.json({ ok: true }))));
      })
    );
    boot({ values: {} });
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem("ctrlcenter:theme", "dark");
    let first!: Promise<unknown>;
    act(() => void (first = flushAccountPrefs()));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    // A change while the first is still out.
    localStorage.setItem("ctrlcenter:theme", "light");
    let second!: Promise<unknown>;
    act(() => void (second = flushAccountPrefs()));
    // The second waits for the first's answer.
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(1);
    answers[0]();
    await first;
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].values).toEqual({ "ctrlcenter:theme": "light" });
    answers[1]();
    await second;
    void result;
  });

  it("keeps a change too large for the account here, and still sends the rest", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const values = JSON.parse(String(init.body)).values;
        sent.push({ method: init.method!, values });
        return "ctrlcenter:themes" in values ? Response.json({ error: "Too big to keep." }, { status: 413 }) : Response.json({ ok: true });
      })
    );
    boot({ values: {} });
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem("ctrlcenter:themes", "x".repeat(5000));
    localStorage.setItem("ctrlcenter:theme", "dark");
    await act(async () => expect(await flushAccountPrefs()).toBe("ok"));
    expect(sent.at(-1)).toEqual({ method: "PATCH", values: { "ctrlcenter:theme": "dark" } });
    expect(result.current.tooLarge).toBe("Too big to keep.");
    // A later change goes without it, and isn't refused for it.
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    await act(async () => expect(await flushAccountPrefs()).toBe("ok"));
    expect(sent.at(-1)).toEqual({ method: "PATCH", values: { "ctrlcenter:favorites": '["plex"]' } });
  });

  it("sends a big change as the page goes without keepalive, which a browser would refuse", async () => {
    const inits: RequestInit[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        inits.push(init);
        return Response.json({ ok: true });
      })
    );
    boot({ values: {} });
    renderHook(() => useSync("sam"));
    localStorage.setItem("ctrlcenter:theme", "dark");
    window.dispatchEvent(new Event("pagehide"));
    await vi.waitFor(() => expect(inits).toHaveLength(1));
    expect(inits[0].keepalive).toBe(true);
    localStorage.setItem("ctrlcenter:themes", "x".repeat(70_000));
    window.dispatchEvent(new Event("pagehide"));
    await vi.waitFor(() => expect(inits).toHaveLength(2));
    expect(inits[1].keepalive).toBe(false);
  });

  it("says when a page isn't syncing, so a save that wasn't made isn't called saved", async () => {
    expect(await flushAccountPrefs()).toBe("inactive");
  });

});

// #1057: a desktop page left open still showed °F a minute after a phone
// set °C, under "Saved to your account".
describe("a page left open, picking up other devices' changes (#1057)", () => {
  let reload: ReturnType<typeof vi.fn>;
  let theirs: Record<string, string> | null;
  let gets: number;
  const DASH = "ctrlcenter:dashboard";
  const board = (d: Record<string, unknown>) => JSON.stringify({ hiddenApps: [], hiddenGroups: [], ...d });
  beforeEach(() => {
    vi.useFakeTimers();
    reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    theirs = { "ctrlcenter:theme": "dark" };
    gets = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (!init?.method || init.method === "GET") {
          gets++;
          return Response.json({ values: theirs });
        }
        sent.push({ method: init.method, values: JSON.parse(String(init.body)).values });
        return Response.json({ ok: true });
      })
    );
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ values: { "ctrlcenter:theme": "dark" } });
  });
  const comeBack = () =>
    act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(10);
    });

  it("shows it in place when it's come back to, with no load, and sends none of it back", async () => {
    const { result } = renderHook(() => useSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    // Nothing new: nothing happens.
    await comeBack();
    expect(gets).toBe(1);
    expect(show).not.toHaveBeenCalled();
    // The phone set something.
    theirs = { "ctrlcenter:theme": "light" };
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await comeBack();
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    expect(show).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
    // The page, showing it, says something may have changed.
    act(() => result.current.changed());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(sent).toEqual([]);
    expect(result.current.state).toBe("saved");
    // It's another device's, not one made here left out.
    expect(result.current.replaced).toBeNull();
  });

  it("asks each minute while in sight, as a wall tablet is, and as the Help says", async () => {
    renderHook(() => useSync("sam"));
    theirs = { "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["plex"]' };
    await act(() => vi.advanceTimersByTimeAsync(60_000 + 10));
    expect(localStorage.getItem("ctrlcenter:favorites")).toBe('["plex"]');
    const fs = await import("node:fs/promises");
    const help = (await fs.readFile(`${process.cwd()}/app/help/topics/using.tsx`, "utf8")).replace(/\s+/g, " ");
    expect(help).toContain("within a minute while it&apos;s in sight");
  });

  it("looks again once it may when it was come back to too soon after the last look", async () => {
    renderHook(() => useSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await comeBack();
    expect(gets).toBe(1);
    theirs = { "ctrlcenter:theme": "light" };
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    await comeBack();
    expect(gets).toBe(1);
    await act(() => vi.advanceTimersByTimeAsync(10_100));
    expect(gets).toBe(2);
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
  });

  it("doesn't take a change of its own still on its way for another's", async () => {
    const { result } = renderHook(() => useSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    // A change here, not sent yet; the account's copy is still the old one.
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    await comeBack();
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    expect(show).not.toHaveBeenCalled();
    // Once sent, what the account holds is what this page sent.
    theirs = { "ctrlcenter:theme": "light" };
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await comeBack();
    expect(show).not.toHaveBeenCalled();
  });

  // The review of #1110: Light, then Dark again, left the key waiting for
  // good: "Saving…" that never ended, and no other device's change to it.
  it("has nothing waiting once a change is put back before it's sent", async () => {
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    localStorage.setItem("ctrlcenter:theme", "dark");
    act(() => result.current.changed());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(sent).toEqual([]);
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    expect(result.current.state).toBe("saved");
    // Beside another change, too.
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    localStorage.setItem("ctrlcenter:theme", "dark");
    localStorage.setItem("ctrlcenter:motion", "reduced");
    act(() => result.current.changed());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(sent).toEqual([{ method: "PATCH", values: { "ctrlcenter:motion": "reduced" } }]);
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    expect(result.current.state).toBe("saved");
    theirs = { "ctrlcenter:theme": "light", "ctrlcenter:motion": "reduced" };
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
  });

  // The send may have got there, only its answer lost.
  it("sends what a change was put back to after a send of it failed", async () => {
    const { result } = renderHook(() => useSync("sam"));
    const answers = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementationOnce(async () => {
      throw new TypeError("Failed to fetch");
    });
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.state).toBe("unsent");
    vi.mocked(fetch).mockImplementation(answers);
    localStorage.setItem("ctrlcenter:theme", "dark");
    act(() => result.current.changed());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(sent).toEqual([{ method: "PATCH", values: { "ctrlcenter:theme": "dark" } }]);
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    expect(result.current.state).toBe("saved");
  });

  it("waits for a few seconds' quiet, not to move under a finger", async () => {
    renderHook(() => useSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    theirs = { "ctrlcenter:theme": "light" };
    // Clicked into the window: the click is someone's.
    document.dispatchEvent(new Event("pointerdown"));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      await vi.advanceTimersByTimeAsync(10);
    });
    // Held, a slider mid-drag: not until it's let go.
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(show).not.toHaveBeenCalled();
    document.dispatchEvent(new Event("pointerup"));
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(show).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(4_100));
    expect(show).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
  });

  // #1362: pinning the first app on a phone gave an open board its Favorites
  // card, and moved the rest down while someone was looking at it.
  describe("a first pin made elsewhere", () => {
    const FAV = "ctrlcenter:favorites";
    let grid: HTMLElement;
    beforeEach(() => {
      grid = document.createElement("div");
      grid.dataset.boardCards = "favorites";
      document.body.append(grid);
    });
    afterEach(() => grid.remove());
    const press = () => document.dispatchEvent(new Event("keydown"));

    it("waits until nobody's using the page, and the rest doesn't", async () => {
      renderHook(() => useSync("sam"));
      await act(() => vi.advanceTimersByTimeAsync(20_000));
      press();
      theirs = { "ctrlcenter:theme": "light", [FAV]: '["plex"]' };
      await comeBack();
      await act(() => vi.advanceTimersByTimeAsync(10_000));
      expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
      expect(localStorage.getItem(FAV)).toBeNull();
      // In use the whole time, for longer than a look at the account takes.
      for (let i = 0; i < 10; i++) {
        press();
        await act(() => vi.advanceTimersByTimeAsync(10_000));
      }
      expect(localStorage.getItem(FAV)).toBeNull();
      // Nothing of it is sent, as if it had been changed here.
      expect(sent).toEqual([]);
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      expect(localStorage.getItem(FAV)).toBe('["plex"]');
      // A second changes the card it's on, in place.
      press();
      theirs = { "ctrlcenter:theme": "light", [FAV]: '["plex","nas"]' };
      await act(() => vi.advanceTimersByTimeAsync(20_000));
      await comeBack();
      await act(() => vi.advanceTimersByTimeAsync(4_000));
      expect(localStorage.getItem(FAV)).toBe('["plex","nas"]');
      // And the last one gone takes the card away, so it waits too.
      press();
      theirs = { "ctrlcenter:theme": "light", [FAV]: "[]" };
      await act(() => vi.advanceTimersByTimeAsync(20_000));
      await comeBack();
      await act(() => vi.advanceTimersByTimeAsync(4_000));
      expect(localStorage.getItem(FAV)).toBe('["plex","nas"]');
      const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
      await act(() => vi.advanceTimersByTimeAsync(4_000));
      expect(localStorage.getItem(FAV)).toBe("[]");
      hidden.mockRestore();
    });

    it("shows after a few seconds' quiet on a page with no such card", async () => {
      grid.dataset.boardCards = "";
      renderHook(() => useSync("sam"));
      await act(() => vi.advanceTimersByTimeAsync(20_000));
      press();
      theirs = { "ctrlcenter:theme": "dark", [FAV]: '["plex"]' };
      await comeBack();
      await act(() => vi.advanceTimersByTimeAsync(4_000));
      expect(localStorage.getItem(FAV)).toBe('["plex"]');
    });
  });

  // A press that started before a search was typed, or a dialog opened: they
  // hold a start board's drawing, not this.
  it("shows it over a search that holds text and an open dialog, which it takes nothing from", async () => {
    renderHook(() => useSync("sam"));
    const search = Object.assign(document.createElement("input"), { type: "search", value: "jelly" });
    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    document.body.append(search, dialog);
    search.dispatchEvent(new Event("input", { bubbles: true }));
    theirs = { "ctrlcenter:theme": "light" };
    await act(() => vi.advanceTimersByTimeAsync(60_000 + 10));
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    expect(search.value).toBe("jelly");
    search.remove();
    dialog.remove();
  });

  // The review of #1110: another tab here set it again meanwhile, and what
  // was read before that was put over it, then sent back.
  it("shows what the account has once it's quiet, not what it had when the page was in use", async () => {
    renderHook(() => useSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    theirs = { "ctrlcenter:theme": "light" };
    document.dispatchEvent(new Event("keydown"));
    await comeBack();
    expect(show).not.toHaveBeenCalled();
    localStorage.setItem("ctrlcenter:theme", "system");
    theirs = { "ctrlcenter:theme": "system" };
    await act(() => vi.advanceTimersByTimeAsync(4_000));
    expect(show).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("system");
  });

  // Sam signed out and Sue in, in another tab: Sam's page took Sue's look
  // and favorites as news, and sent the next change made on it to Sue.
  it("takes nothing of another account's, sends it nothing, and loads again once free", async () => {
    const { result } = renderHook(() => useSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    const draft = document.createElement("textarea");
    document.body.append(draft);
    draft.value = "- Media:";
    draft.dispatchEvent(new Event("input", { bubbles: true }));
    localStorage.setItem(ACCOUNT_MARK_KEY, "sue");
    localStorage.setItem("ctrlcenter:theme", "light");
    const sues = JSON.stringify({ id: "sue", keys: ["ctrlcenter:theme"], base: {}, at: {} });
    localStorage.setItem(PENDING_KEY, sues);
    theirs = { "ctrlcenter:theme": "light" };
    await comeBack();
    expect(show).not.toHaveBeenCalled();
    act(() => result.current.changed());
    expect(await act(() => flushAccountPrefs())).toBe("signed-out");
    window.dispatchEvent(new Event("pagehide"));
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
    expect(sent).toEqual([]);
    expect(localStorage.getItem(PENDING_KEY)).toBe(sues);
    // It says it isn't in step; a draft on it isn't loaded over.
    expect(result.current.state).toBe("off");
    expect(reload).not.toHaveBeenCalled();
    draft.remove();
    await act(() => vi.advanceTimersByTimeAsync(2_000));
    expect(reload).toHaveBeenCalled();
    expect(redraw).not.toHaveBeenCalled();
  });

  it("has the server draw the page again for a start board or My board changed elsewhere, once nobody's using it", async () => {
    localStorage.setItem(DASH, board({ start: "home" }));
    boot({ values: { "ctrlcenter:theme": "dark", [DASH]: board({ start: "home" }) } });
    theirs = { "ctrlcenter:theme": "dark", [DASH]: board({ start: "home" }) };
    renderHook(() => useSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    // An app hidden elsewhere: the page leaves it out by itself.
    theirs = { "ctrlcenter:theme": "dark", [DASH]: board({ start: "home", hiddenApps: ["nas"] }) };
    await comeBack();
    expect(show).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(redraw).not.toHaveBeenCalled();
    document.dispatchEvent(new Event("keydown"));
    theirs = { "ctrlcenter:theme": "dark", [DASH]: board({ start: "media", hiddenApps: ["nas"] }) };
    await comeBack();
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(show).toHaveBeenCalledTimes(2);
    expect(redraw).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(redraw).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });

  it("leaves it for the next look when storage refuses it", async () => {
    const { result } = renderHook(() => useSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    theirs = { "ctrlcenter:theme": "light" };
    const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    await comeBack();
    full.mockRestore();
    expect(show).not.toHaveBeenCalled();
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    // Nor is the old one sent as a change of this browser's.
    act(() => result.current.changed());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(sent).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await comeBack();
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
  });

  it("only minds the dashboard in a browser that keeps its own look (#1020)", async () => {
    localStorage.setItem(OWN_PREFS_KEY, "sam");
    boot({ state: "own", values: { "ctrlcenter:theme": "dark" } });
    renderHook(() => useSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    theirs = { "ctrlcenter:theme": "light" };
    await comeBack();
    expect(show).not.toHaveBeenCalled();
    theirs = { "ctrlcenter:theme": "light", "ctrlcenter:favorites": '["plex"]' };
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await comeBack();
    expect(localStorage.getItem("ctrlcenter:favorites")).toBe('["plex"]');
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
  });
});
// #1055: Units changed on an open page while offline was sent over the
// phone's newer choice, which had been set back to what it was.
describe("a change's time, by the account's clock (#1055)", () => {
  const UNITS = "ctrlcenter:prefs";
  type Body = { method: string; values: Record<string, string | null>; base?: Record<string, string | null>; at?: Record<string, number> };
  let bodies: Body[];
  let answer: (b: Body) => Response;
  let theirs: { values: Record<string, string> | null; changed?: Record<string, number> };
  const pending = () => JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null");
  beforeEach(() => {
    bodies = [];
    theirs = { values: null };
    vi.stubGlobal("location", { ...window.location, reload: vi.fn() });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (!init?.method || init.method === "GET") return Response.json(theirs);
        const b = { method: init.method, ...JSON.parse(String(init.body)) } as Body;
        bodies.push(b);
        return answer(b);
      })
    );
  });

  it("records the account's time for what a change was made from, and sends it with a change that waited", async () => {
    answer = () => Response.json({ error: "down" }, { status: 503 });
    localStorage.setItem(UNITS, '{"units":"metric"}');
    boot({ values: { [UNITS]: '{"units":"metric"}' }, changed: { [UNITS]: 100 } });
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem(UNITS, '{"units":"imperial"}');
    act(() => result.current.changed());
    expect(pending()).toEqual({ id: "sam", keys: [UNITS], base: { [UNITS]: '{"units":"metric"}' }, at: { [UNITS]: 100 } });
    await act(() => flushAccountPrefs());
    // Fresh, it goes without; it failed, so it waited, and goes with both.
    expect(bodies[0].at).toBeUndefined();
    answer = () => Response.json({ ok: true, conflicts: { [UNITS]: '{"units":"metric"}' }, changed: { [UNITS]: 300 } });
    // Back online.
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await new Promise((r) => setTimeout(r, 10));
    });
    expect(bodies[1]).toMatchObject({ base: { [UNITS]: '{"units":"metric"}' }, at: { [UNITS]: 100 } });
    // The account's newer one is shown, and the next change here is made
    // from it, at its time.
    expect(localStorage.getItem(UNITS)).toBe('{"units":"metric"}');
    expect(pending()).toBeNull();
    localStorage.setItem(UNITS, '{"units":"imperial"}');
    act(() => result.current.changed());
    expect(pending()).toEqual({ id: "sam", keys: [UNITS], base: { [UNITS]: '{"units":"metric"}' }, at: { [UNITS]: 300 } });
  });

  it("takes the time of what it sent from the answer, so its next change is made from that", async () => {
    answer = () => Response.json({ ok: true, conflicts: {}, changed: { [UNITS]: 500, "ctrlcenter:theme": 400 } });
    localStorage.setItem(UNITS, "a");
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ values: { [UNITS]: "a", "ctrlcenter:theme": "dark" }, changed: { [UNITS]: 100, "ctrlcenter:theme": 100 } });
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem(UNITS, "b");
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    expect(pending()).toBeNull();
    localStorage.setItem(UNITS, "c");
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    // The theme keeps the time this page had for it: its value here is
    // still the one that went with that time, whatever the account's now.
    expect(pending().at).toEqual({ [UNITS]: 500, "ctrlcenter:theme": 100 });
  });

  it("takes a time the account has for a key it holds as this page does, when it looks again", async () => {
    vi.useFakeTimers();
    answer = () => Response.json({ ok: true });
    localStorage.setItem(UNITS, "a");
    boot({ values: { [UNITS]: "a" }, changed: { [UNITS]: 100 } });
    const { result } = renderHook(() => useSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    // Changed on the phone and back: nothing new to show, but a later time.
    theirs = { values: { [UNITS]: "a" }, changed: { [UNITS]: 300 } };
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(show).not.toHaveBeenCalled();
    localStorage.setItem(UNITS, "b");
    act(() => result.current.changed());
    expect(pending().at).toEqual({ [UNITS]: 300 });
  });

  it("takes the times of what it gave an account that had nothing kept", async () => {
    answer = (b) => Response.json({ ok: true, changed: b.method === "PUT" ? { "ctrlcenter:theme": 700, "ctrlcenter:font": 700 } : {} });
    localStorage.setItem("ctrlcenter:theme", "dark");
    localStorage.setItem("ctrlcenter:font", "inter");
    boot({ state: "upload", changed: { "ctrlcenter:font": 50 } });
    const { result } = renderHook(() => useSync("sam"));
    // Changed while the PUT is out: made from what the PUT gave, at its time.
    localStorage.setItem("ctrlcenter:font", "mono");
    act(() => result.current.changed());
    await vi.waitFor(() => expect(bodies[0]?.method).toBe("PUT"));
    await act(() => Promise.resolve());
    expect(pending()).toEqual({ id: "sam", keys: ["ctrlcenter:font"], base: { "ctrlcenter:font": "inter" }, at: { "ctrlcenter:font": 700 } });
  });

  it("records no time where the account gave none, as a version that keeps none", async () => {
    answer = () => Response.json({ ok: true });
    localStorage.setItem(UNITS, "a");
    boot({ values: { [UNITS]: "a" }, changed: { [UNITS]: 100 } });
    const { result } = renderHook(() => useSync("sam"));
    localStorage.setItem(UNITS, "b");
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    localStorage.setItem(UNITS, "c");
    act(() => result.current.changed());
    expect(pending()).toEqual({ id: "sam", keys: [UNITS], base: { [UNITS]: "b" }, at: {} });
  });
});

// #1056: a page left open on the laptop sent its waiting pin over the
// phone's newer list.
describe("a waiting change to your dashboard, merged (#1056)", () => {
  const FAV = "ctrlcenter:favorites";
  const list = (...ids: string[]) => JSON.stringify(ids);
  type Body = { values: Record<string, string | null>; base?: Record<string, string | null>; at?: Record<string, number> };
  let bodies: Body[];
  let answer: (b: Body) => Response;
  let reload: ReturnType<typeof vi.fn>;
  const pending = () => JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null");
  const online = () =>
    act(async () => {
      window.dispatchEvent(new Event("online"));
      await new Promise((r) => setTimeout(r, 10));
    });
  beforeEach(() => {
    bodies = [];
    reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        const b = JSON.parse(String(init!.body)) as Body;
        bodies.push(b);
        return answer(b);
      })
    );
    localStorage.setItem(FAV, list("plex"));
    boot({ values: { [FAV]: list("plex") }, changed: { [FAV]: 100 } });
  });
  const offlinePin = async (sync: { current: ReturnType<typeof useAccountSync> }) => {
    answer = () => Response.json({ error: "down" }, { status: 503 });
    localStorage.setItem(FAV, list("plex", "jellyfin"));
    act(() => sync.current.changed());
    await act(() => flushAccountPrefs());
  };

  it("shows the merge at once, and makes the next change from it", async () => {
    const { result } = renderHook(() => useSync("sam"));
    await offlinePin(result);
    const both = list("plex", "mealie", "jellyfin");
    answer = () => Response.json({ ok: true, conflicts: {}, merged: { [FAV]: both }, changed: { [FAV]: 300 } });
    await online();
    expect(bodies.at(-1)).toMatchObject({ base: { [FAV]: list("plex") }, at: { [FAV]: 100 } });
    expect(localStorage.getItem(FAV)).toBe(both);
    expect(show).toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(pending()).toBeNull();
    expect(result.current.state).toBe("saved");
    // Pinned again here, from the merge, and says so.
    answer = () => Response.json({ ok: true, conflicts: {}, changed: { [FAV]: 400 } });
    localStorage.setItem(FAV, list("plex", "mealie", "jellyfin", "nas"));
    act(() => result.current.changed());
    expect(pending()).toEqual({ id: "sam", keys: [FAV], base: { [FAV]: both }, at: { [FAV]: 300 } });
    await act(() => flushAccountPrefs());
    expect(bodies.at(-1)).toEqual({ values: { [FAV]: list("plex", "mealie", "jellyfin", "nas") }, base: { [FAV]: both }, at: { [FAV]: 300 }, fresh: [FAV] });
  });

  it("merges again what was changed here while the merge was on its way", async () => {
    const { result } = renderHook(() => useSync("sam"));
    await offlinePin(result);
    const both = list("plex", "mealie", "jellyfin");
    // Its send, held on its way; NAS pinned meanwhile.
    let answered: () => void = () => {};
    const out = new Promise<void>((r) => (answered = r));
    vi.mocked(fetch).mockImplementationOnce(async (_url, init) => {
      await out;
      bodies.push(JSON.parse(String(init!.body)) as Body);
      return Response.json({ ok: true, conflicts: {}, merged: { [FAV]: both }, changed: { [FAV]: 300 } });
    });
    const sending = flushAccountPrefs();
    await act(() => Promise.resolve());
    localStorage.setItem(FAV, list("plex", "jellyfin", "nas"));
    act(() => result.current.changed());
    answered();
    await act(() => sending);
    // Left as it is here, and still to go.
    expect(localStorage.getItem(FAV)).toBe(list("plex", "jellyfin", "nas"));
    expect(result.current.state).toBe("saving");
    // Changed from what was sent, at the time before the merge, so the
    // account merges it rather than taking this page's list over Mealie.
    answer = (b) => Response.json({ ok: true, conflicts: {}, merged: { [FAV]: mergeDashboardPref(true, b.base![FAV], b.values[FAV], both)! }, changed: { [FAV]: 400 } });
    await act(() => flushAccountPrefs());
    expect(bodies.at(-1)).toEqual({ values: { [FAV]: list("plex", "jellyfin", "nas") }, base: { [FAV]: list("plex", "jellyfin") }, at: { [FAV]: 100 }, fresh: [FAV] });
    expect(localStorage.getItem(FAV)).toBe(list("plex", "mealie", "jellyfin", "nas"));
    expect(pending()).toBeNull();
    expect(result.current.state).toBe("saved");
    // Unpinned after: a fresh change again.
    answer = () => Response.json({ ok: true, conflicts: {}, changed: { [FAV]: 500 } });
    localStorage.setItem(FAV, list("plex", "mealie"));
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    expect(bodies.at(-1)).toMatchObject({ values: { [FAV]: list("plex", "mealie") }, at: { [FAV]: 400 } });
  });

  // The review of #1110: the second pin went as the whole list, over one
  // pinned on a phone since, and nothing said so.
  it("merges a second pin made before the first could be sent, and one the page hadn't heard of", async () => {
    const { result } = renderHook(() => useSync("sam"));
    await offlinePin(result);
    localStorage.setItem(FAV, list("plex", "jellyfin", "nas"));
    act(() => result.current.changed());
    // The account, where a phone pinned Mealie at 300.
    let theirs = list("plex", "mealie");
    let time = 300;
    answer = (b) => {
      if (time > b.at![FAV]) theirs = mergeDashboardPref(true, b.base![FAV], b.values[FAV], theirs)!;
      else theirs = b.values[FAV]!;
      time += 100;
      return Response.json({ ok: true, conflicts: {}, merged: { [FAV]: theirs }, changed: { [FAV]: time } });
    };
    await act(() => flushAccountPrefs());
    expect(theirs).toBe(list("plex", "mealie", "jellyfin", "nas"));
    expect(localStorage.getItem(FAV)).toBe(theirs);
    // A phone again, a moment before a pin here, with no look between.
    theirs = list("plex", "mealie", "jellyfin", "nas", "wiki");
    time = 1000;
    localStorage.setItem(FAV, list("plex", "mealie", "jellyfin", "nas", "photos"));
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    expect(localStorage.getItem(FAV)).toBe(list("plex", "mealie", "jellyfin", "nas", "wiki", "photos"));
    expect(result.current.state).toBe("saved");
  });

  // Its answer lost, not the send: the account had Jellyfin, and merging it
  // back in would undo the unpin.
  it("takes out an app pinned in a send whose answer was lost, and unpinned since", async () => {
    const { result } = renderHook(() => useSync("sam"));
    await offlinePin(result);
    localStorage.setItem(FAV, list("plex"));
    act(() => result.current.changed());
    answer = (b) => Response.json({ ok: true, conflicts: {}, merged: { [FAV]: mergeDashboardPref(true, b.base![FAV], b.values[FAV], list("plex", "jellyfin"))! }, changed: { [FAV]: 300 } });
    await act(() => flushAccountPrefs());
    expect(bodies.at(-1)!.values).toEqual({ [FAV]: list("plex") });
    expect(localStorage.getItem(FAV)).toBe(list("plex"));
    expect(pending()).toBeNull();
    expect(result.current.state).toBe("saved");
  });

  // As sign-out has it: what the merge left out is for the next page to say.
  it("leaves the next load to say a start board wasn't kept, when the page is about to go", async () => {
    const DASH = "ctrlcenter:dashboard";
    const board = (d: Record<string, unknown>) => JSON.stringify({ hiddenApps: [], hiddenGroups: [], ...d });
    localStorage.setItem(DASH, board({ start: "home" }));
    boot({ values: { [DASH]: board({ start: "home" }) }, changed: { [DASH]: 100 } });
    const { result } = renderHook(() => useSync("sam"));
    answer = () => Response.json({ error: "down" }, { status: 503 });
    localStorage.setItem(DASH, board({ start: "media" }));
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    answer = () => Response.json({ ok: true, conflicts: {}, merged: { [DASH]: board({ start: "kitchen" }) }, replaced: [DASH], changed: { [DASH]: 300 } });
    const stay = leavePage();
    await act(() => flushAccountPrefs());
    stay();
    expect(show).not.toHaveBeenCalled();
    expect(localStorage.getItem(DASH)).toBe(board({ start: "media" }));
    expect(pending()).toMatchObject({ keys: [DASH], base: { [DASH]: board({ start: "media" }) }, at: { [DASH]: 100 }, replaced: [DASH], choices: ["start"] });
  });

  // The try-out of #1056: a start board chosen offline lost to the phone's,
  // and the page said only "Saved to your account".
  it("says a start board chosen here wasn't kept, where the merge kept the account's", async () => {
    const DASH = "ctrlcenter:dashboard";
    const board = (d: Record<string, unknown>) => JSON.stringify({ hiddenApps: [], hiddenGroups: [], ...d });
    localStorage.setItem(DASH, board({ start: "home" }));
    boot({ values: { [FAV]: list("plex"), [DASH]: board({ start: "home" }) }, changed: { [FAV]: 100, [DASH]: 100 } });
    const { result } = renderHook(() => useSync("sam"));
    answer = () => Response.json({ error: "down" }, { status: 503 });
    localStorage.setItem(DASH, board({ start: "media", hiddenApps: ["nas"] }));
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    const kitchen = board({ start: "kitchen", hiddenApps: ["nas"] });
    answer = () => Response.json({ ok: true, conflicts: {}, merged: { [DASH]: kitchen }, replaced: [DASH], changed: { [DASH]: 300 } });
    await act(() => flushAccountPrefs());
    expect(result.current.state).toBe("replaced");
    expect(result.current.replaced).toEqual([DASH]);
    // Which choice, and the one kept, for the page to name it.
    expect(result.current.replacedChoices).toEqual({ start: "kitchen" });
    expect(localStorage.getItem(DASH)).toBe(kitchen);
    expect(pending()).toBeNull();
  });

  it("settles a merge that's just what this page has", async () => {
    const { result } = renderHook(() => useSync("sam"));
    await offlinePin(result);
    answer = () => Response.json({ ok: true, conflicts: {}, merged: { [FAV]: list("plex", "jellyfin") }, changed: { [FAV]: 300 } });
    await online();
    expect(reload).not.toHaveBeenCalled();
    expect(pending()).toBeNull();
    expect(result.current.state).toBe("saved");
    // And what it's made from next is the merge, at its time.
    localStorage.setItem(FAV, list("jellyfin"));
    act(() => result.current.changed());
    expect(pending()).toEqual({ id: "sam", keys: [FAV], base: { [FAV]: list("plex", "jellyfin") }, at: { [FAV]: 300 } });
  });
});
