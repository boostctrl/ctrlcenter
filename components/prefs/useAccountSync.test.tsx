import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, renderHook, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useAccountSync } from "./useAccountSync";
import AccountPrefsChoice from "./AccountPrefsChoice";
import { ACCOUNT_MARK_KEY, type AccountPrefsBoot } from "@/lib/account-prefs-keys";
import { flushAccountPrefs } from "@/lib/account-prefs-client";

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

describe("the question on a browser with its own choices", () => {
  function Harness() {
    const { choice } = useAccountSync("sam");
    return choice ? (
      <AccountPrefsChoice choice={choice} packs={[]} appNames={{ nas: "NAS", plex: "Plex", wiki: "Wiki" }} />
    ) : (
      <p>answered</p>
    );
  }

  it("keeps this browser's, everywhere", async () => {
    const user = userEvent.setup();
    localStorage.setItem("ctrlcenter:theme", "dark");
    boot({ state: "ask", values: { "ctrlcenter:theme": "light" } });
    render(<Harness />);
    const dialog = screen.getByRole("dialog", { name: "This browser has its own look" });
    // Each side summed up; the account's chosen to start with.
    const account = screen.getByRole("radio", { name: "Your account's" });
    expect(document.activeElement).toBe(account);
    expect(dialog.textContent).toContain("The site's theme, light");
    expect(dialog.textContent).toContain("The site's theme, dark");
    await user.click(screen.getByRole("radio", { name: "This browser's" }));
    await user.click(screen.getByRole("button", { name: "Use this browser's everywhere" }));
    expect(sent).toEqual([{ method: "PUT", values: { "ctrlcenter:theme": "dark" } }]);
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBe("sam");
    screen.getByText("answered");
  });

  it("uses the account's, with this browser's favorites added, and loads again to show them", async () => {
    const user = userEvent.setup();
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    localStorage.setItem("ctrlcenter:theme", "dark");
    localStorage.setItem("ctrlcenter:favorites", '["nas","plex"]');
    boot({ state: "ask", values: { "ctrlcenter:theme": "light", "ctrlcenter:favorites": '["plex","wiki"]' } });
    render(<Harness />);
    await user.click(screen.getByRole("checkbox", { name: "Add this browser's favorites to mine (NAS)" }));
    await user.click(screen.getByRole("checkbox", { name: /^Add this browser's favorites/ }));
    await user.click(screen.getByRole("button", { name: "Keep my account's" }));
    expect(sent).toEqual([{ method: "PATCH", values: { "ctrlcenter:favorites": '["plex","wiki","nas"]' } }]);
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    expect(localStorage.getItem("ctrlcenter:favorites")).toBe('["plex","wiki","nas"]');
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBe("sam");
    expect(reload).toHaveBeenCalled();
  });

  it("asks again next time when put off, and says when the account can't be reached", async () => {
    const user = userEvent.setup();
    status = 500;
    boot({ state: "ask", values: { "ctrlcenter:theme": "light" } });
    localStorage.setItem("ctrlcenter:theme", "dark");
    render(<Harness />);
    // Only the account's side offers to add favorites; this browser has none to add.
    expect(screen.queryByRole("checkbox")).toBeNull();
    await user.click(screen.getByRole("radio", { name: "This browser's" }));
    await user.click(screen.getByRole("button", { name: "Use this browser's everywhere" }));
    screen.getByRole("alert");
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBeNull();
    await user.keyboard("{Escape}");
    screen.getByText("answered");
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBeNull();
  });
});
