import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import EarlierVersions, { WENT_BACK_KEY } from "./EarlierVersions";

// Going back to a dated copy of the config (#1413), from Admin → Backup.
const AT = Date.parse("2026-12-30T18:05:00Z");
const copy = (n: number, over = {}) => ({ name: `2026-12-${30 - n}T18-05-00-000Z.before-save.yaml`, at: AT - n * 86_400_000, before: "save", state: "ok", ...over });
const NONE = { same: false, back: [], gone: [], changed: [], wider: [], credentials: [], notes: [], dropsUnknown: false };
const CHANGES = {
  ...NONE,
  back: [{ what: "Apps", names: ["Jellyfin"] }],
  gone: [{ what: "Cards", names: ["Weather", "Notes"] }],
  changed: [{ what: "Settings", names: ["Page title"] }],
  wider: [{ what: "Boards", for: "everyone", names: ["Photos", "Baby, first year"] }],
  credentials: ["Sonarr"],
  notes: ["Nightly: the push check gets a new address. Put it in the job that reports to it."],
};

afterEach(() => {
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

type Answer = () => Response | Promise<Response>;
function show(answers: Record<string, Answer | Answer[]>) {
  const sent: { url: string; method: string; body?: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      sent.push({ url, method, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      const answer = answers[`${method} ${url}`];
      return Array.isArray(answer) ? (answer.length > 1 ? answer.shift()! : answer[0])() : answer();
    })
  );
  const onRestored = vi.fn();
  render(<EarlierVersions onRestored={onRestored} />);
  return { sent, onRestored, user: userEvent.setup() };
}
const KEPT = "2026-12-31T18-05-00-000Z.before-restore.yaml";
const wentBack = () => JSON.parse(window.sessionStorage.getItem(WENT_BACK_KEY)!) as unknown;
const LIST = "GET /api/config/copies";
const at = (n: number) => `/api/config/copies/${copy(n).name}`;
const json = (body: unknown, status = 200) => () => Response.json(body, { status });

describe("EarlierVersions", () => {
  it("says there are none yet", async () => {
    show({ [LIST]: json({ copies: [] }) });
    await screen.findByText("No earlier versions yet");
  });

  it("offers to try again when the list doesn't come", async () => {
    const { user } = show({ [LIST]: [json({ error: "no" }, 500), json({ copies: [copy(0)] })] });
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByText(/Dec 30, 2026/);
  });

  it("lists each with its date and what it's from before, and no way back to one it can't read", async () => {
    show({ [LIST]: json({ copies: [copy(0), copy(1, { before: "import" }), copy(2, { state: "unreadable" }), copy(3, { state: "newer", before: "upgrade" })] }) });
    const rows = await screen.findAllByRole("listitem");
    expect(rows.map((r) => within(r).queryAllByRole("button").length)).toEqual([1, 1, 0, 0]);
    within(rows[0]).getByText("From before a change");
    within(rows[1]).getByText("From before an import");
    within(rows[2]).getByText(/CtrlCenter can't read it/);
    within(rows[2]).getByText(`config-copies/${copy(2).name}`);
    within(rows[3]).getByText(/A newer CtrlCenter wrote it/);
  });

  it("goes back only once what would change is on the page, by keyboard alone", async () => {
    const { sent, onRestored, user } = show({ [LIST]: json({ copies: [copy(0), copy(1)] }), [`GET ${at(1)}`]: json({ changes: CHANGES, seen: "abc" }), [`POST ${at(1)}`]: json({ ok: true, kept: KEPT }) });
    await screen.findAllByRole("listitem");
    expect(screen.queryByRole("button", { name: "Go back to this version" })).toBeNull();
    await user.tab();
    await user.tab();
    const see = screen.getByRole("button", { name: /^See what changes: Tue, Dec 29, 2026/ });
    expect(document.activeElement).toBe(see);
    await user.keyboard("{Enter}");
    const panel = await screen.findByRole("group", { name: /^Going back to Tue, Dec 29, 2026/ });
    await within(panel).findByText("Comes back");
    expect(see.getAttribute("aria-expanded")).toBe("true");
    expect(see.getAttribute("aria-controls")).toBe(panel.id);
    // Each kind with its names, one apart from the next.
    const said = [...panel.querySelectorAll("dd")].map((dd) => [dd.firstChild!.textContent, ...[...dd.querySelectorAll("li")].map((li) => li.textContent)]);
    expect(said).toEqual([
      ["Boards, for everyone:", "Photos", "Baby, first year"],
      ["Apps:", "Jellyfin"],
      ["Cards:", "Weather", "Notes"],
      ["Settings:", "Page title"],
      [expect.stringMatching(/^If you've replaced one since/), "Sonarr"],
      [expect.stringMatching(/^Nightly: the push check/)],
    ]);
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Go back to this version" }));
    await user.keyboard("{Enter}");
    await waitFor(() => expect(onRestored).toHaveBeenCalled());
    expect(wentBack()).toEqual({ to: copy(1).at, kept: KEPT, dropsUnknown: false });
    expect(sent.at(-1)).toEqual({ url: at(1), method: "POST", body: { seen: "abc" } });
  });

  it("has nothing to press where nothing would change", async () => {
    const { user } = show({ [LIST]: json({ copies: [copy(0)] }), [`GET ${at(0)}`]: json({ changes: { ...NONE, same: true }, seen: "x" }) });
    await user.click(await screen.findByRole("button", { name: /^See what/ }));
    await screen.findByText(/Nothing would change/);
    expect(screen.queryByRole("button", { name: "Go back to this version" })).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Hide changes: / }));
    expect(screen.queryByRole("group")).toBeNull();
  });

  // A file can differ in what this version can't read, or in its comments.
  it("goes back where only the file differs", async () => {
    const changes = { ...NONE, gone: [{ what: "Settings this version doesn't know", names: ["settings.nightSky"] }], dropsUnknown: true };
    const { onRestored, user } = show({ [LIST]: json({ copies: [copy(0)] }), [`GET ${at(0)}`]: json({ changes, seen: "x" }), [`POST ${at(0)}`]: json({ ok: true, kept: KEPT }) });
    await user.click(await screen.findByRole("button", { name: /^See what/ }));
    await user.click(await screen.findByRole("button", { name: "Go back to this version" }));
    await waitFor(() => expect(onRestored).toHaveBeenCalled());
    expect(wentBack()).toMatchObject({ dropsUnknown: true });
  });

  it("starts from what was done, once the page is back", async () => {
    const back = (over: object, copies: object[]) => {
      window.sessionStorage.setItem(WENT_BACK_KEY, JSON.stringify({ to: copy(1).at, kept: copy(0).name, dropsUnknown: false, ...over }));
      cleanup();
      show({ [LIST]: json({ copies }) });
      return screen.findByText(/^Went back/);
    };
    const said = await back({}, [copy(0), copy(1)]);
    expect(said.textContent).toMatch(/^Went back to the version from Tue, Dec 29, 2026, \d+:05 [AP]M\b.*\. The one you had is the first below, from Wed, Dec 30, 2026, \d+:05 [AP]M\b.*\.$/);
    await waitFor(() => expect(document.activeElement).toBe(said));
    // Said once.
    expect(window.sessionStorage.getItem(WENT_BACK_KEY)).toBeNull();
    // Not there any more itself, and what was here is a copy from before.
    const older = await back({ to: copy(3).at, kept: copy(1).name, dropsUnknown: true }, [copy(0), copy(1)]);
    expect(older.textContent).toMatch(/from Sun, Dec 27, 2026.*\. The one you had is below, from Tue, Dec 29, 2026.*, with the settings this version doesn't know or can't read\.$/);
    expect((await back({ kept: null }, [copy(1)])).textContent).toMatch(/\. The one you had couldn't be kept: the server's log says why\.$/);
  });

  it("tells two of one minute apart, by the second or closer, and which of them it went back to", async () => {
    const [a, b, c, d] = [41_000, 12_000, -60_000, -59_999].map((ms, i) => ({ ...copy(0), name: `2026-12-30T18-05-0${i}-000Z.before-save.yaml`, at: AT + ms }));
    window.sessionStorage.setItem(WENT_BACK_KEY, JSON.stringify({ to: b.at, kept: a.name, dropsUnknown: false }));
    show({ [LIST]: json({ copies: [a, b, d, c, copy(1)] }) });
    const rows = await screen.findAllByRole("listitem");
    const dates = rows.map((r) => r.querySelector("p")!.textContent!);
    expect(dates.map((t) => /:0\d[\d:.]*/.exec(t)![0])).toEqual([":05:41", ":05:12", ":04:00.001", ":04:00.000", ":05"]);
    within(rows[1]).getByRole("button", { name: `See what changes: ${dates[1]}` });
    expect(screen.getByText(/^Went back/).textContent).toBe(`Went back to the version from ${dates[1]}. The one you had is the first below, from ${dates[0]}.`);
  });

  it("shows the first of many, and all of them when asked", async () => {
    const names = Array.from({ length: 141 }, (_, i) => `App ${i + 1}`);
    const { user } = show({ [LIST]: json({ copies: [copy(0)] }), [`GET ${at(0)}`]: json({ changes: { ...NONE, gone: [{ what: "Apps", names }] }, seen: "x" }) });
    await user.click(await screen.findByRole("button", { name: /^See what/ }));
    const all = await screen.findByRole("button", { name: "Show all 141: Goes away, Apps" });
    expect(screen.queryByText("App 13")).toBeNull();
    all.focus();
    await user.keyboard("{Enter}");
    screen.getByText("App 141");
    // On from the first that's new, not from wherever the button went.
    expect(document.activeElement).toBe(screen.getByText("App 13"));
    await user.click(screen.getByRole("button", { name: "Show fewer: Goes away, Apps" }));
    expect(screen.queryByText("App 141")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Show all 141: Goes away, Apps" }));
  });

  it("looks again when the configuration changed meanwhile", async () => {
    const other = { ...NONE, gone: [{ what: "Apps", names: ["Added meanwhile"] }] };
    const { sent, onRestored, user } = show({
      [LIST]: json({ copies: [copy(0)] }),
      [`GET ${at(0)}`]: [json({ changes: CHANGES, seen: "a" }), json({ changes: other, seen: "b" })],
      [`POST ${at(0)}`]: [json({ error: "The configuration changed meanwhile, so nothing was restored. Look at what would change again." }, 409), json({ ok: true, kept: null })],
    });
    await user.click(await screen.findByRole("button", { name: /^See what/ }));
    await user.click(await screen.findByRole("button", { name: "Go back to this version" }));
    const said = await screen.findByText(/changed meanwhile/);
    screen.getByText(/Added meanwhile/);
    await waitFor(() => expect(document.activeElement).toBe(said));
    // What would change is next, and the way back after it.
    await user.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Go back to this version" }));
    expect(onRestored).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Go back to this version" }));
    await waitFor(() => expect(onRestored).toHaveBeenCalled());
    expect(wentBack()).toMatchObject({ kept: null });
    expect(sent.at(-1)!.body).toEqual({ seen: "b" });
  });

  it("reads the list again when that version has gone", async () => {
    const gone = { error: "That version isn't there any more: only the last ten are kept." };
    const { user } = show({ [LIST]: [json({ copies: [copy(0), copy(1)] }), json({ copies: [copy(0)] })], [`GET ${at(1)}`]: json({ changes: CHANGES, seen: "a" }), [`POST ${at(1)}`]: json(gone, 404) });
    await user.click(await screen.findByRole("button", { name: /^See what changes: Tue/ }));
    await user.click(await screen.findByRole("button", { name: "Go back to this version" }));
    const said = await screen.findByText(/isn't there any more/);
    await waitFor(() => expect(document.activeElement).toBe(said));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("goes back once however often it's pressed, and keeps the focus there through it", async () => {
    let answer: (r: Response) => void = () => {};
    const { sent, user } = show({ [LIST]: json({ copies: [copy(0)] }), [`GET ${at(0)}`]: json({ changes: CHANGES, seen: "a" }), [`POST ${at(0)}`]: () => new Promise<Response>((done) => (answer = done)) });
    await user.click(await screen.findByRole("button", { name: /^See what/ }));
    await user.click(await screen.findByRole("button", { name: "Go back to this version" }));
    const busy = await screen.findByRole("button", { name: "Going back…" });
    expect(busy.getAttribute("aria-disabled")).toBe("true");
    await waitFor(() => expect(document.activeElement).toBe(busy));
    await user.click(busy);
    await user.click(screen.getByRole("button", { name: /^Hide changes/ }));
    expect(sent.filter((s) => s.method === "POST")).toHaveLength(1);
    answer(Response.json({ error: "There's no room on the server's disk, so nothing was changed." }, { status: 507 }));
    const said = await screen.findByText(/no room on the server's disk/);
    await waitFor(() => expect(document.activeElement).toBe(said));
    screen.getByRole("button", { name: "Go back to this version" });
  });
});
