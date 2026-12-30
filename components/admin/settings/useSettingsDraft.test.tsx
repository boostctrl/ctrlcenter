import { describe, it, expect, vi, afterEach } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { boardSchema, integrationSchema, newInstance, settingsSchema, statusAnnouncementSchema, type InstanceOf } from "@/lib/schema";
import { THEME_PACKS, packKey } from "@/lib/theme";
import { useSettingsDraft } from "./useSettingsDraft";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

// A feed card's URL rows as Boards & widgets opens them: half-typed blank
// rows saved earlier are trimmed, and a card with none left keeps one to
// type into, as it had when it was added (#951).
describe("a feed card's URL rows in the draft", () => {
  const draft = (...urls: string[][]) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const widgets = urls.map((u, i) => ({ ...newInstance("feed", `feed-${i}`), urls: u }));
    const { result } = renderHook(() => useSettingsDraft(settingsSchema.parse({}), widgets, [], [], []));
    return result.current.widgets.map((w) => (w as InstanceOf<"feed">).urls);
  };

  it("trims blank rows, and keeps a box to type into when none are left", () => {
    expect(draft(["", "https://news.example/rss", " "], [""], [])).toEqual([["https://news.example/rss"], [""], [""]]);
  });
});

// Something stored by its own editor, as the pause of the last such change
// ends and before the page is drawn again: the save that was waiting held the
// list without it, and took it away again (#1336).
type Draft = ReturnType<typeof useSettingsDraft>;
describe("a change stored as a save is about to go out", () => {
  const service = (id: string) => integrationSchema.parse({ id, type: "portainer", name: id, url: "https://p.lan" });
  const board = (id: string) => boardSchema.parse({ id, name: id });

  it.each([
    ["an integration", (d: Draft, id: string) => d.adoptIntegrations((list) => [...list, service(id)]), (d: Draft) => d.integrations.map((i) => i.id)],
    ["a board", (d: Draft, id: string) => d.adoptBoards((list) => [...list, board(id)]), (d: Draft) => d.boards.map((b) => b.id)],
    ["a setting", (d: Draft, id: string) => d.storeSettings((s) => ({ ...s, statusAnnouncements: [...s.statusAnnouncements, statusAnnouncementSchema.parse({ id })] })), (d: Draft) => d.settings.statusAnnouncements.map((a) => a.id)],
  ])("keeps %s", async (what, store, held) => {
    vi.useFakeTimers();
    const sent: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => (sent.push(String(init?.body)), Response.json({}))));
    const { result } = renderHook(() => useSettingsDraft(settingsSchema.parse({}), [], [], [], []));
    await act(async () => void (await store(result.current, "one")));
    await act(async () => {
      // Stored, not drawn yet, and the pause after the first one ends.
      await store(result.current, "two");
      await vi.advanceTimersByTimeAsync(600);
    });
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(held(result.current)).toEqual(["one", "two"]);
    // Nothing goes out but what storing a setting sends itself.
    expect(sent.map((body) => [body.includes("one"), body.includes("two")])).toEqual(what === "a setting" ? [[true, false], [true, true]] : []);
  });

  // Sent beside an autosave still on its way, it could land first, and the
  // older settings over it (#1336).
  it("waits its turn behind a save on its way, and keeps both", async () => {
    vi.useFakeTimers();
    const sent: Record<string, unknown>[] = [];
    const land: (() => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((_url: string, init?: RequestInit) => {
        sent.push(JSON.parse(String(init?.body)));
        return new Promise<Response>((done) => land.push(() => done(Response.json({}))));
      })
    );
    const { result } = renderHook(() => useSettingsDraft(settingsSchema.parse({}), [], [], [], []));
    act(() => result.current.setSettings((s) => ({ ...s, title: "Lab" })));
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(sent).toEqual([{ title: "Lab" }]);
    let stored = false;
    act(() => void result.current.storeSettings((s) => ({ ...s, title: `${s.title} two` })).then(() => (stored = true)));
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(sent).toHaveLength(1);
    await act(async () => land[0]());
    expect(sent.at(-1)).toEqual({ title: "Lab two" });
    expect(stored).toBe(false);
    await act(async () => land[1]());
    expect(stored).toBe(true);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(sent).toHaveLength(2);
    expect(result.current.settings.title).toBe("Lab two");
  });

  // The try-out of #937: the admin's own pages kept the old look until they
  // were loaded again.
  it("gives what the site looks like once it's stored, from Site look or from a theme", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
    const looked = vi.fn();
    const { result } = renderHook(() => useSettingsDraft(settingsSchema.parse({}), [], [], [], THEME_PACKS, undefined, looked));
    act(() => result.current.setSettings((s) => ({ ...s, title: "Lab" })));
    await act(() => vi.advanceTimersByTimeAsync(700));
    expect(looked).not.toHaveBeenCalled();
    act(() => result.current.updateTheme({ design: "flat" }));
    expect(looked).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(700));
    expect(looked).toHaveBeenCalledTimes(1);
    expect(looked.mock.calls[0][0]).toMatchObject({ title: "Lab", theme: { design: "flat" } });
    const colors = { dark: { ...THEME_PACKS[0].dark, accentFrom: "#ff0055" }, light: THEME_PACKS[0].light };
    act(() => result.current.applyDefaultTheme(packKey(THEME_PACKS[0])));
    await act(() => vi.advanceTimersByTimeAsync(700));
    await act(() => result.current.storeGallery(async () => ({ before: [], after: [{ key: packKey(THEME_PACKS[0]), builtin: THEME_PACKS[0].name, ...colors }] })));
    expect(looked).toHaveBeenCalledTimes(3);
    expect(looked.mock.calls[2][0].theme.accentFrom).toBe("#ff0055");
  });

  // The server gives the site's copy of a theme an edit to it (#937): a later
  // save of the look from this page keeps it.
  it("takes in what an edit to the site's theme changed, and sends it only with the next change", async () => {
    vi.useFakeTimers();
    const sent: { theme?: Record<string, unknown> }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => (sent.push(JSON.parse(String(init?.body))), Response.json({}))));
    const base = settingsSchema.parse({});
    const { result } = renderHook(() => useSettingsDraft({ ...base, theme: { ...base.theme, preset: "Default" } }, [], [], [], THEME_PACKS));
    const after = [{ builtin: "Default", key: "Default", design: "flat" as const }];
    await act(() => result.current.storeGallery(async () => ({ before: [], after })));
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(sent).toEqual([]);
    expect(result.current.settings.theme.design).toBe("flat");
    act(() => result.current.updateTheme({ font: "lora" }));
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(sent).toMatchObject([{ theme: { design: "flat", font: "lora" } }]);
  });
});

// A board's sections go with a save where they're not what the page had, and
// are left out where they are, as another page may have changed them (#1313).
describe("a board's sections in a save", () => {
  const areas = [{ id: "s", title: "Films" }];
  const sections = [{ widget: "news", type: "feed", area: "s" }];

  it("sends them for a board not stored yet, and then only once they change", async () => {
    vi.useFakeTimers();
    const sent: { layout: { areas?: unknown; phone?: unknown } }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => (sent.push(JSON.parse(String(init?.body)).upsert[0]), Response.json({}))));
    const { result } = renderHook(() => useSettingsDraft(settingsSchema.parse({}), [newInstance("feed", "news")], [], [], []));
    const change = async (edit: () => void) => {
      act(edit);
      await act(() => vi.advanceTimersByTimeAsync(2000));
      return sent.at(-1)!.layout;
    };
    const { layout } = boardSchema.parse({ id: "x", name: "x", layout: { sections, areas } });
    expect((await change(() => {
      result.current.addBoard("Films");
      result.current.updateBoardLayout("films", () => layout);
    })).areas).toEqual(areas);
    expect(await change(() => result.current.updateBoardRows("films", (rows) => rows.map((r) => ({ ...r, span: 6 }))))).not.toHaveProperty("areas");
    expect((await change(() => result.current.updateBoardLayout("films", (l) => ({ ...l, areas: [{ id: "s", title: "Cinema" }] })))).areas).toEqual([{ id: "s", title: "Cinema" }]);
    expect(sent).toHaveLength(3);
    expect(sent.every((b) => !("phone" in b.layout))).toBe(true);
  });
});
