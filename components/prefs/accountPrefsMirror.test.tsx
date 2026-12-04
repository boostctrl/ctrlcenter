import { describe, it, expect, beforeEach } from "vitest";
import { accountPrefsScript, ACCOUNT_MARK_KEY, PENDING_KEY, VISITOR_KEY, type AccountPrefs } from "@/lib/account-prefs-keys";
import { serializeForScript } from "@/lib/serialize";

// The inline script that brings an account's preferences into the browser
// before the first paint (#637), run as the page runs it.
function load(id: string | null, values: AccountPrefs | null = null, extra: { unavailable?: boolean } = {}) {
  delete window.__ccAccountPrefs;
  new Function(accountPrefsScript(serializeForScript({ id, values, ...extra })))();
  return window.__ccAccountPrefs;
}
const store = () =>
  Object.fromEntries(
    Object.keys(localStorage)
      .sort()
      .map((k) => [k, localStorage.getItem(k)])
  );

beforeEach(() => localStorage.clear());

describe("bringing an account's preferences in (#637)", () => {
  it("leaves a visitor's browser alone", () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    expect(load(null)).toBeUndefined();
    expect(store()).toEqual({ "ctrlcenter:theme": "dark" });
  });

  it("takes the account's on a browser with nothing of its own, and puts the visitor's back on sign-out", () => {
    localStorage.setItem("ctrlcenter:signin-name", "sam");
    expect(load("sam", { "ctrlcenter:theme": "light" })).toMatchObject({ state: "ok" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBe("sam");

    load(null);
    expect(store()).toEqual({ "ctrlcenter:signin-name": "sam" });
  });

  it("makes this browser's the account's when the account has none kept", () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    expect(load("sam", null)).toMatchObject({ state: "upload" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBe("sam");
    // An account reset to nothing asks nothing of a new browser either…
    localStorage.clear();
    localStorage.setItem("ctrlcenter:theme", "dark");
    expect(load("sam", {})).toMatchObject({ state: "upload" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    // …while a browser that follows the account takes the reset.
    expect(load("sam", {})).toMatchObject({ state: "ok" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBeNull();
  });

  it("asks when both have choices and they differ, showing this browser's meanwhile", () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    expect(load("sam", { "ctrlcenter:theme": "light" })).toMatchObject({ state: "ask", values: { "ctrlcenter:theme": "light" } });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    expect(localStorage.getItem(ACCOUNT_MARK_KEY)).toBeNull();
    // Asked again on the next load, until answered.
    expect(load("sam", { "ctrlcenter:theme": "light" })).toMatchObject({ state: "ask" });
    // The same choices on both sides need no question.
    localStorage.setItem("ctrlcenter:theme", "light");
    expect(load("sam", { "ctrlcenter:theme": "light" })).toMatchObject({ state: "ok" });
  });

  it("follows the account's copy on every later load, changes from other devices included", () => {
    load("sam", { "ctrlcenter:theme": "light" });
    localStorage.setItem("ctrlcenter:font", "stale");
    load("sam", { "ctrlcenter:theme": "dark", "ctrlcenter:favorites": "[]" });
    expect(store()).toMatchObject({ "ctrlcenter:theme": "dark", "ctrlcenter:favorites": "[]" });
    expect(localStorage.getItem("ctrlcenter:font")).toBeNull();
  });

  it("never shows one account's choices to the next one signed in here", () => {
    localStorage.setItem("ctrlcenter:theme", "dark");
    load("sam", { "ctrlcenter:theme": "dark" });
    load("sam", { "ctrlcenter:theme": "dark", "ctrlcenter:favorites": '["sams-app"]' });
    // Kim signs in next, with nothing kept: the visitor's choices start Kim off.
    expect(load("kim", null)).toMatchObject({ state: "upload" });
    expect(localStorage.getItem("ctrlcenter:favorites")).toBeNull();
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    expect(JSON.parse(localStorage.getItem(VISITOR_KEY)!)).toEqual({ "ctrlcenter:theme": "dark" });
  });

  it("carries a stored string that tries to end the script as plain text", () => {
    const sly = '</script><script>window.pwned=1</script>';
    load("sam", { "ctrlcenter:theme": sly });
    expect(accountPrefsScript(serializeForScript({ id: "sam", values: { "ctrlcenter:theme": sly } }))).not.toContain("</script>");
    expect(localStorage.getItem("ctrlcenter:theme")).toBe(sly);
  });

  it("keeps what this browser changed and the account hasn't confirmed (#654)", () => {
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem("ctrlcenter:theme", "light");
    localStorage.setItem("ctrlcenter:font", '{"dark":"mono"}');
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme"] }));
    // The page was drawn from the account's older copy.
    expect(load("sam", { "ctrlcenter:theme": "dark", "ctrlcenter:font": '{"dark":"inter"}' })).toMatchObject({ state: "ok" });
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
    expect(localStorage.getItem("ctrlcenter:font")).toBe('{"dark":"inter"}');
    // Another account's pending changes aren't this one's, and sign-out
    // takes them with it.
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "lee", keys: ["ctrlcenter:font"] }));
    load("sam", { "ctrlcenter:theme": "dark" });
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("dark");
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: "sam", keys: ["ctrlcenter:theme"] }));
    load(null);
    expect(localStorage.getItem(PENDING_KEY)).toBeNull();
  });

  it("leaves the browser alone, and doesn't sync, when the account's copy couldn't be read (#654)", () => {
    localStorage.setItem(ACCOUNT_MARK_KEY, "sam");
    localStorage.setItem("ctrlcenter:theme", "light");
    expect(load("sam", null, { unavailable: true })).toBeUndefined();
    expect(localStorage.getItem("ctrlcenter:theme")).toBe("light");
  });
});
