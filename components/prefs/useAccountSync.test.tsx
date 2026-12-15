import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useAccountSync } from "./useAccountSync";
import { ACCOUNT_MARK_KEY, OWN_PREFS_KEY, PENDING_KEY, VISITOR_KEY, type AccountPrefsBoot } from "@/lib/account-prefs-keys";
import { flushAccountPrefs, followAccountPrefs, keepOwnPrefsHere, keepsOwnPrefs, sendPrefs } from "@/lib/account-prefs-client";
import { mergeDashboardPref } from "@/lib/account-prefs-merge";

// Sending a signed-in account's preferences back as they change (#637).
let sent: { method: string; values: Record<string, string | null> }[];
let status: number;

beforeEach(() => {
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
};

describe("useAccountSync", () => {
  it("does nothing for a visitor", async () => {
    const { result } = renderHook(() => useAccountSync(null));
    localStorage.setItem("ctrlcenter:theme", "dark");
    act(() => result.current.changed());
    await flushAccountPrefs();
    expect(sent).toEqual([]);
  });

  it("makes this browser's choices the account's when it had none", async () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ state: "upload" });
    renderHook(() => useAccountSync("sam"));
    await vi.waitFor(() => expect(sent).toEqual([{ method: "PUT", values: { "ctrlcenter:theme": "dark" } }]));
  });

  it("sends only what changed, once things settle, and before sign-out", async () => {
    vi.useFakeTimers();
    localStorage.setItem("ctrlcenter:theme", "dark");
    localStorage.setItem("ctrlcenter:font", '{"dark":"inter"}');
    boot({ values: { "ctrlcenter:theme": "dark", "ctrlcenter:font": '{"dark":"inter"}' } });
    const { result } = renderHook(() => useAccountSync("sam"));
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
    const { result } = renderHook(() => useAccountSync("sam"));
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
    const { result } = renderHook(() => useAccountSync("sam"));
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
    const { result } = renderHook(() => useAccountSync("sam"));
    localStorage.setItem("ctrlcenter:density", "compact");
    act(() => result.current.changed());
    expect(await keepOwnPrefsHere("sam")).toBe("ok");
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
    expect(await keepOwnPrefsHere("sam")).toBe("ok");
    expect(localStorage.getItem("ctrlcenter:theme")).toBeNull();
    expect(localStorage.getItem("ctrlcenter:prefs")).toBeNull();
    expect(localStorage.getItem("ctrlcenter:favorites")).toBe('["plex"]');
    expect(keepsOwnPrefs("sam")).toBe(true);

    // Nor with no stash at all.
    localStorage.clear();
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    expect(await keepOwnPrefsHere("sam")).toBe("ok");
    expect(localStorage.getItem("ctrlcenter:theme")).toBeNull();
  });

  it("changes nothing when the account can't be reached, so nothing made here is lost", async () => {
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem(VISITOR_KEY, JSON.stringify({ "ctrlcenter:theme": "dark" }));
    boot({ values: { "ctrlcenter:theme": "light" } });
    const { result } = renderHook(() => useAccountSync("sam"));
    status = 500;
    localStorage.setItem("ctrlcenter:density", "compact");
    act(() => result.current.changed());
    expect(await keepOwnPrefsHere("sam")).toBe("failed");
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    expect(localStorage.getItem("ctrlcenter:density")).toBe("compact");
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBe("sam");
    expect(keepsOwnPrefs("sam")).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  // A review of the try-out's fixes: a conflict or a merge in the send
  // before the switch asked for a load, at once on a page out of sight,
  // before the switch was written.
  it("doesn't load the page again on its own before the switch is written, out of sight or not", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const switched: (string | null)[] = [];
    reload.mockImplementation(() => switched.push(localStorage.getItem(OWN_PREFS_KEY)));
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    boot({ values: { "ctrlcenter:theme": "light" } });
    const { result } = renderHook(() => useAccountSync("sam"));
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, conflicts: { "ctrlcenter:density": "cozy" } })));
    localStorage.setItem("ctrlcenter:density", "compact");
    act(() => result.current.changed());
    expect(await keepOwnPrefsHere("sam")).toBe("ok");
    // Once, as the switch loads it, with the switch written.
    expect(switched).toEqual(["sam"]);
    // A switch that couldn't be made leaves the page to load again on its own.
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "down" }, { status: 503 })));
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    act(() => result.current.changed());
    expect(await followAccountPrefs()).toBe("failed");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ok: true, conflicts: { "ctrlcenter:favorites": "[]" } })));
    await act(() => flushAccountPrefs());
    expect(switched).toEqual(["sam", "sam"]);
    hidden.mockRestore();
  });

  it("follows the account again, keeping this browser's look as it is now for signing out", async () => {
    localStorage.setItem(OWN_PREFS_KEY, "sam");
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem(VISITOR_KEY, JSON.stringify({ "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["nas"]' }));
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem("ctrlcenter:favorites", '["plex"]');
    boot({ state: "own", values: { "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["plex"]' } });
    const { result } = renderHook(() => useAccountSync("sam"));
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
    const { result } = renderHook(() => useAccountSync("sam"));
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
    expect(await keepOwnPrefsHere("sam")).toBe("ok");
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    expect(keepsOwnPrefs("sam")).toBe(true);
  });

  it("keeps a dashboard change the account hasn't confirmed pending across the switch", async () => {
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem(VISITOR_KEY, "{}");
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:dashboard", "ctrlcenter:theme"] }));
    status = 413;
    expect(await keepOwnPrefsHere("sam")).toBe("ok");
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)!)).toMatchObject({ id: "sam", keys: ["ctrlcenter:dashboard"] });
  });
});

describe("saying where its changes stand (#1022)", () => {
  it("is saving while a change is on its way, saved once the account has it, and not when it couldn't be", async () => {
    vi.useFakeTimers();
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ values: { "ctrlcenter:theme": "dark" } });
    const { result } = renderHook(() => useAccountSync("sam"));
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
    // Left open, it's tried again.
    const tries = sent.length;
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(sent.length).toBe(tries + 1);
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
    const { result } = renderHook(() => useAccountSync("sam"));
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
  it("sends a change that waited with what it was changed from, and loads again when the account has a newer one", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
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
    const { result } = renderHook(() => useAccountSync("sam"));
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
    expect(reload).toHaveBeenCalled();
    // The newer one's key stays waiting, for the load to settle; the other was made.
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)!).keys).toEqual(["ctrlcenter:theme"]);
  });

  it("doesn't load the page again under someone who pressed Save now, but once they've left it", async () => {
    vi.useFakeTimers();
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    let down = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        down ? Response.json({ error: "down" }, { status: 503 }) : Response.json({ ok: true, conflicts: { "ctrlcenter:theme": "dawn" } })
      )
    );
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ values: { "ctrlcenter:theme": "dark" } });
    const { result } = renderHook(() => useAccountSync("sam"));
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    // Save now sends it, and the account kept another device's change:
    // the page says so, and isn't loaded again under the hand that pressed.
    down = false;
    document.dispatchEvent(new Event("pointerdown"));
    expect(await act(() => flushAccountPrefs())).toBe("ok");
    expect(reload).not.toHaveBeenCalled();
    expect(result.current.state).toBe("replaced");
    expect(JSON.parse(localStorage.getItem(PENDING_KEY)!).keys).toEqual(["ctrlcenter:theme"]);
    // Left alone for a minute, it loads again to show the account's.
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(reload).toHaveBeenCalledTimes(1);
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
    const { result } = renderHook(() => useAccountSync("sam"));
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

  it("says a change made here was left for another device's, after loading, until the next change", async () => {
    vi.useFakeTimers();
    boot({ values: {}, replaced: true, replacedKeys: ["ctrlcenter:density"] });
    const { result } = renderHook(() => useAccountSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(10));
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
    const { result } = renderHook(() => useAccountSync("sam"));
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
    const first = renderHook(() => useAccountSync("sam"));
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
    const next = renderHook(() => useAccountSync("sam"));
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
      const sync = useAccountSync("sam");
      if (seen.at(-1) !== sync.state) seen.push(sync.state);
      return sync;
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
    const { result } = renderHook(() => useAccountSync("sam"));
    await vi.waitFor(() => expect(result.current.state).toBe("off"));
  });

  it("keeps a change made while the account takes this browser's choices", async () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ state: "upload" });
    const { result } = renderHook(() => useAccountSync("sam"));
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
    const { result } = renderHook(() => useAccountSync("sam"));
    await vi.waitFor(() => expect(result.current.state).toBe("unsent"));
  });
});

// The try-out of #1057: a change that waited offline lost to another
// device's, and the page loaded again seconds after it came back online,
// over an open "Reset all settings?", over half a search (wiped), and
// mid-word in Display name.
describe("a change that lost, loading again only once the page is free", () => {
  let reload: ReturnType<typeof vi.fn>;
  let down: boolean;
  beforeEach(() => {
    vi.useFakeTimers();
    reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    down = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (!init?.method || init.method === "GET") return Response.json({ values: { "ctrlcenter:density": "compact" } });
        return down ? Response.json({ error: "down" }, { status: 503 }) : Response.json({ ok: true, conflicts: { "ctrlcenter:density": "compact" } });
      })
    );
    localStorage.setItem("ctrlcenter:density", "comfortable");
    boot({ values: { "ctrlcenter:density": "comfortable" } });
  });
  // Density set offline here; meanwhile a phone set it too.
  const offline = async () => {
    const { result } = renderHook(() => useAccountSync("sam"));
    localStorage.setItem("ctrlcenter:density", "cozy");
    act(() => result.current.changed());
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(result.current.state).toBe("unsent");
    return result;
  };
  // Back online, the account has the phone's.
  const lose = async (sync?: { current: ReturnType<typeof useAccountSync> }) => {
    const result = sync ?? (await offline());
    down = false;
    await act(async () => {
      window.dispatchEvent(new Event("online"));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(result.current.state).toBe("replaced");
    expect(result.current.replaced).toEqual(["ctrlcenter:density"]);
  };

  it("waits while a text field holds what was typed in it, and loads once it's empty and a minute has passed", async () => {
    const result = await offline();
    const search = document.createElement("input");
    search.type = "search";
    document.body.append(search);
    await act(() => vi.advanceTimersByTimeAsync(2 * 60_000));
    search.value = "jelly";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    document.dispatchEvent(new Event("keydown"));
    await lose(result);
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    expect(reload).not.toHaveBeenCalled();
    search.value = "";
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(reload).toHaveBeenCalledTimes(1);
    search.remove();
  });

  it("waits while a dialog is open, and loads once it's closed", async () => {
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "alertdialog");
    dialog.setAttribute("aria-modal", "true");
    document.body.append(dialog);
    await lose();
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    expect(reload).not.toHaveBeenCalled();
    dialog.remove();
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("loads at once when nobody has used the page, as a wall tablet's", async () => {
    await lose();
    expect(reload).toHaveBeenCalledTimes(1);
  });
});

// A review of the try-out's fixes: the notice the page-load script gave
// went to "Saved" as the merge it made was sent; and after a send's merge
// left a start board out, the next change said "Saved".
describe("saying a change made here wasn't kept, until something is changed here", () => {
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
    const { result } = renderHook(() => useAccountSync("sam"));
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
    // A change made here does.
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
    const { result } = renderHook(() => useAccountSync("sam"));
    await vi.waitFor(() => expect(bodies).toHaveLength(1));
    await act(() => Promise.resolve());
    expect(result.current.state).toBe("replaced");
    expect(result.current.replaced).toEqual(["ctrlcenter:density", MOTION]);
  });

  it("keeps saying a start board a merge left out wasn't kept, through other changes, until it's changed here", async () => {
    localStorage.setItem(DASH, board({ start: "home" }));
    localStorage.setItem("ctrlcenter:density", "comfortable");
    boot({ values: { [DASH]: board({ start: "home" }), "ctrlcenter:density": "comfortable" }, changed: { [DASH]: 100, "ctrlcenter:density": 100 } });
    const { result } = renderHook(() => useAccountSync("sam"));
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
    document.dispatchEvent(new Event("pointerdown"));
    await act(() => flushAccountPrefs());
    expect(result.current.state).toBe("replaced");
    // Density changed here: the start board here is still Media, and the
    // page still waits to load again. Its send merges the start board again,
    // from what was sent, which can't tell it was left out.
    localStorage.setItem("ctrlcenter:density", "compact");
    act(() => result.current.changed());
    // On its way, it's saving, Save now and all, what wasn't kept still
    // named: "replaced" read "Saved to your account" with nothing sent.
    expect(result.current.state).toBe("saving");
    expect(result.current.replaced).toEqual([DASH]);
    // Held on its way, to see what it says meanwhile.
    let answered: () => void = () => {};
    const out = new Promise<void>((r) => (answered = r));
    vi.mocked(fetch).mockImplementationOnce(async (_url, init) => {
      await out;
      const b = JSON.parse(String(init!.body)) as Body;
      bodies.push(b);
      return answer(b);
    });
    const sending = flushAccountPrefs();
    await act(() => Promise.resolve());
    expect(result.current.state).toBe("saving");
    answered();
    await act(() => sending);
    expect(bodies.at(-1)!.values).toMatchObject({ "ctrlcenter:density": "compact", [DASH]: board({ start: "media" }) });
    expect(result.current.state).toBe("replaced");
    expect(result.current.replaced).toEqual([DASH]);
    // An app hidden here changes the dashboard, not its start board: still
    // said.
    localStorage.setItem(DASH, board({ start: "media", hiddenApps: ["nas"] }));
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    expect(result.current.state).toBe("replaced");
    expect(result.current.replaced).toEqual([DASH]);
    // The start board changed here to the account's: nothing more to say.
    answer = () => Response.json({ ok: true, conflicts: {}, merged: { [DASH]: kitchen }, replaced: [], changed: { [DASH]: 300 } });
    localStorage.setItem(DASH, kitchen);
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    expect(result.current.state).toBe("saved");
  });
});

describe("in step with the account, whatever the page does (#654)", () => {
  const pending = () => JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null");

  it("marks a change pending at once, and clears it once the account has it", async () => {
    vi.useFakeTimers();
    boot({ values: { "ctrlcenter:theme": "dark" } });
    localStorage.setItem("ctrlcenter:theme", "dark");
    const { result } = renderHook(() => useAccountSync("sam"));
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
    renderHook(() => useAccountSync("sam"));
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
    const { result } = renderHook(() => useAccountSync("sam"));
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
    const { result } = renderHook(() => useAccountSync("sam"));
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
    renderHook(() => useAccountSync("sam"));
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

  it("loads again when it's come back to and the account has a change from elsewhere", async () => {
    renderHook(() => useAccountSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    // Nothing new: nothing happens.
    await comeBack();
    expect(gets).toBe(1);
    expect(reload).not.toHaveBeenCalled();
    // The phone set something.
    theirs = { "ctrlcenter:theme": "light" };
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await comeBack();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("asks now and then while in sight, as a wall tablet is", async () => {
    renderHook(() => useAccountSync("sam"));
    theirs = { "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["plex"]' };
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000 + 10));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("doesn't count its own change still on its way, nor ask again within seconds", async () => {
    const { result } = renderHook(() => useAccountSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    // A change here, not sent yet; the account's copy is still the old one.
    localStorage.setItem("ctrlcenter:theme", "light");
    act(() => result.current.changed());
    await comeBack();
    expect(reload).not.toHaveBeenCalled();
    await comeBack();
    expect(gets).toBe(1);
    // Once sent, what the account holds is what this page sent.
    theirs = { "ctrlcenter:theme": "light" };
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await comeBack();
    expect(reload).not.toHaveBeenCalled();
  });

  it("waits until nobody's pressing anything, and never loads again over something typed", async () => {
    renderHook(() => useAccountSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    theirs = { "ctrlcenter:theme": "light" };
    // Clicked into the window: the click is someone's.
    document.dispatchEvent(new Event("pointerdown"));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(reload).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("never loads again over a search typed into, but does once it's gone", async () => {
    renderHook(() => useAccountSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    theirs = { "ctrlcenter:theme": "light" };
    const field = document.createElement("input");
    field.type = "search";
    document.body.append(field);
    field.value = "half a sentence";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await comeBack();
    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));
    expect(reload).not.toHaveBeenCalled();
    // A search cleared, once it's gone: the page follows the account again.
    field.value = "";
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(reload).toHaveBeenCalledTimes(1);
    field.remove();
  });

  // A review of the try-out's fixes: after Display name, or quiet hours,
  // was changed, My account never loaded again for another device's change,
  // as the field, in the page while it's open, held text.
  it("lets a field that saves as it changes hold the load while it has the keyboard, and a minute after its last input", async () => {
    renderHook(() => useAccountSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    theirs = { "ctrlcenter:theme": "light" };
    const name = document.createElement("input");
    document.body.append(name);
    name.focus();
    name.value = "Sam P";
    name.dispatchEvent(new Event("input", { bubbles: true }));
    await comeBack();
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
    expect(reload).not.toHaveBeenCalled();
    name.blur();
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(reload).toHaveBeenCalledTimes(1);
    // Quiet hours' Until, changed and left: a minute, then it loads.
    const until = document.createElement("input");
    until.type = "time";
    document.body.append(until);
    until.value = "07:30";
    until.dispatchEvent(new Event("input", { bubbles: true }));
    theirs = { "ctrlcenter:theme": "dawn" };
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await comeBack();
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(reload).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(12_000));
    expect(reload).toHaveBeenCalledTimes(2);
    name.remove();
    until.remove();
  });

  it("holds the load for a draft a load would lose, as long as it holds what was typed", async () => {
    renderHook(() => useAccountSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    theirs = { "ctrlcenter:theme": "light" };
    // A field of a form that's submitted, one not valid yet, and one marked.
    const form = document.createElement("form");
    const invite = document.createElement("input");
    form.append(invite);
    const zone = document.createElement("input");
    zone.setAttribute("aria-invalid", "true");
    const marked = document.createElement("input");
    marked.setAttribute("data-text-draft", "true");
    document.body.append(form, zone, marked);
    for (const el of [invite, zone, marked]) {
      el.value = "half";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    await comeBack();
    for (const el of [invite, zone, marked]) {
      await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
      expect(reload).not.toHaveBeenCalled();
      if (el === zone) el.removeAttribute("aria-invalid");
      else el.value = "";
    }
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(reload).toHaveBeenCalledTimes(1);
    form.remove();
    zone.remove();
    marked.remove();
  });

  it("goes on checking after a search was typed, and a switch flipped holds nothing", async () => {
    renderHook(() => useAccountSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    const box = document.createElement("input");
    box.type = "checkbox";
    document.body.append(box);
    box.dispatchEvent(new Event("input", { bubbles: true }));
    theirs = { "ctrlcenter:theme": "light" };
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000 + 10));
    expect(reload).toHaveBeenCalledTimes(1);
    box.remove();
  });

  it("counts scrolling as using the page, and waits for an open dialog", async () => {
    renderHook(() => useAccountSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    theirs = { "ctrlcenter:theme": "light" };
    document.dispatchEvent(new Event("wheel"));
    await comeBack();
    expect(reload).not.toHaveBeenCalled();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    document.body.append(dialog);
    await act(() => vi.advanceTimersByTimeAsync(5 * 60_000));
    expect(reload).not.toHaveBeenCalled();
    dialog.remove();
    await act(() => vi.advanceTimersByTimeAsync(61_000));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("only minds the dashboard in a browser that keeps its own look (#1020)", async () => {
    localStorage.setItem(OWN_PREFS_KEY, "sam");
    boot({ state: "own", values: { "ctrlcenter:theme": "dark" } });
    renderHook(() => useAccountSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    theirs = { "ctrlcenter:theme": "light" };
    await comeBack();
    expect(reload).not.toHaveBeenCalled();
    theirs = { "ctrlcenter:theme": "light", "ctrlcenter:favorites": '["plex"]' };
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await comeBack();
    expect(reload).toHaveBeenCalledTimes(1);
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
    const { result } = renderHook(() => useAccountSync("sam"));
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
    // The account's newer one stays; the page loads again to show it.
    expect(window.location.reload).toHaveBeenCalled();
  });

  it("takes the time of what it sent from the answer, so its next change is made from that", async () => {
    answer = () => Response.json({ ok: true, conflicts: {}, changed: { [UNITS]: 500, "ctrlcenter:theme": 400 } });
    localStorage.setItem(UNITS, "a");
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ values: { [UNITS]: "a", "ctrlcenter:theme": "dark" }, changed: { [UNITS]: 100, "ctrlcenter:theme": 100 } });
    const { result } = renderHook(() => useAccountSync("sam"));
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
    const { result } = renderHook(() => useAccountSync("sam"));
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    // Changed on the phone and back: nothing new to show, but a later time.
    theirs = { values: { [UNITS]: "a" }, changed: { [UNITS]: 300 } };
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(window.location.reload).not.toHaveBeenCalled();
    localStorage.setItem(UNITS, "b");
    act(() => result.current.changed());
    expect(pending().at).toEqual({ [UNITS]: 300 });
  });

  it("takes the times of what it gave an account that had nothing kept", async () => {
    answer = (b) => Response.json({ ok: true, changed: b.method === "PUT" ? { "ctrlcenter:theme": 700, "ctrlcenter:font": 700 } : {} });
    localStorage.setItem("ctrlcenter:theme", "dark");
    localStorage.setItem("ctrlcenter:font", "inter");
    boot({ state: "upload", changed: { "ctrlcenter:font": 50 } });
    const { result } = renderHook(() => useAccountSync("sam"));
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
    const { result } = renderHook(() => useAccountSync("sam"));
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

  it("loads again to show the merge, the change left waiting as one from what was sent", async () => {
    const { result } = renderHook(() => useAccountSync("sam"));
    await offlinePin(result);
    answer = () => Response.json({ ok: true, conflicts: {}, merged: { [FAV]: list("plex", "mealie", "jellyfin") }, changed: { [FAV]: 300 } });
    await online();
    expect(bodies.at(-1)).toMatchObject({ base: { [FAV]: list("plex") }, at: { [FAV]: 100 } });
    expect(reload).toHaveBeenCalled();
    // The next load settles it against the account's merge, which has what
    // was sent; the time from before it, so it's merged again.
    expect(pending()).toEqual({ id: "sam", keys: [FAV], base: { [FAV]: list("plex", "jellyfin") }, at: { [FAV]: 100 } });
    expect(result.current.state).not.toBe("replaced");
  });

  it("keeps merging a pin made after, while someone waiting on a send keeps the page as it is", async () => {
    const { result } = renderHook(() => useAccountSync("sam"));
    await offlinePin(result);
    answer = () => Response.json({ ok: true, conflicts: {}, merged: { [FAV]: list("plex", "mealie", "jellyfin") }, changed: { [FAV]: 300 } });
    // Save now: no load under the hand that pressed it.
    document.dispatchEvent(new Event("pointerdown"));
    expect(await act(() => flushAccountPrefs())).toBe("ok");
    expect(reload).not.toHaveBeenCalled();
    expect(result.current.state).toBe("saved");
    // Pinned again here: fresh, yet it goes as one that waited, so the
    // account merges it rather than taking this page's list over Mealie.
    localStorage.setItem(FAV, list("plex", "jellyfin", "nas"));
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    const pin = bodies.at(-1)!;
    expect(pin).toEqual({ values: { [FAV]: list("plex", "jellyfin", "nas") }, base: { [FAV]: list("plex", "jellyfin") }, at: { [FAV]: 100 } });
    // As the account merges it: the pin, with Mealie kept.
    expect(mergeDashboardPref(true, pin.base![FAV], pin.values[FAV], list("plex", "mealie", "jellyfin"), null)).toBe(
      list("plex", "mealie", "jellyfin", "nas")
    );
    // Unpinned here after: the account takes it out too.
    localStorage.setItem(FAV, list("plex"));
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    const unpin = bodies.at(-1)!;
    expect(mergeDashboardPref(true, unpin.base![FAV], unpin.values[FAV], list("plex", "mealie", "jellyfin"), null)).toBe(list("plex", "mealie"));
  });

  it("loads again once free to show a merge that came while the page was in use", async () => {
    vi.useFakeTimers();
    let theirs = { values: { [FAV]: list("plex") }, changed: { [FAV]: 100 } };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (!init?.method || init.method === "GET") return Response.json(theirs);
        const b = JSON.parse(String(init.body)) as Body;
        bodies.push(b);
        return answer(b);
      })
    );
    const { result } = renderHook(() => useAccountSync("sam"));
    await offlinePin(result);
    answer = () => Response.json({ ok: true, conflicts: {}, merged: { [FAV]: list("plex", "mealie", "jellyfin") }, changed: { [FAV]: 300 } });
    theirs = { values: { [FAV]: list("plex", "mealie", "jellyfin") }, changed: { [FAV]: 300 } };
    document.dispatchEvent(new Event("pointerdown"));
    await act(() => flushAccountPrefs());
    expect(reload).not.toHaveBeenCalled();
    // A look at the account meanwhile asks for no second load.
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(reload).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(41_000));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  // The try-out of #1056: a start board chosen offline lost to the phone's,
  // and the page said only "Saved to your account".
  it("says a start board chosen here wasn't kept, where the merge kept the account's, and leaves the next load to say so too", async () => {
    const DASH = "ctrlcenter:dashboard";
    const board = (d: Record<string, unknown>) => JSON.stringify({ hiddenApps: [], hiddenGroups: [], ...d });
    localStorage.setItem(DASH, board({ start: "home" }));
    boot({ values: { [FAV]: list("plex"), [DASH]: board({ start: "home" }) }, changed: { [FAV]: 100, [DASH]: 100 } });
    const { result } = renderHook(() => useAccountSync("sam"));
    answer = () => Response.json({ error: "down" }, { status: 503 });
    localStorage.setItem(DASH, board({ start: "media", hiddenApps: ["nas"] }));
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    const kitchen = board({ start: "kitchen", hiddenApps: ["nas"] });
    answer = () => Response.json({ ok: true, conflicts: {}, merged: { [DASH]: kitchen }, replaced: [DASH], changed: { [DASH]: 300 } });
    document.dispatchEvent(new Event("pointerdown"));
    await act(() => flushAccountPrefs());
    expect(result.current.state).toBe("replaced");
    expect(result.current.replaced).toEqual([DASH]);
    expect(pending()).toMatchObject({ keys: [DASH], replaced: [DASH] });
    // Only what was hidden, merged: nothing to say.
    answer = () => Response.json({ ok: true, conflicts: {}, merged: { [DASH]: kitchen }, replaced: [], changed: { [DASH]: 300 } });
    localStorage.setItem(DASH, board({ start: "kitchen", hiddenApps: ["nas", "wiki"] }));
    act(() => result.current.changed());
    await act(() => flushAccountPrefs());
    expect(result.current.state).toBe("saved");
    // What the next load is told stays till then.
    expect(pending()).toMatchObject({ replaced: [DASH] });
  });

  it("settles a merge that's just what this page has", async () => {
    const { result } = renderHook(() => useAccountSync("sam"));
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
