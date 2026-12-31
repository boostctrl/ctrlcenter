import { describe, it, expect } from "vitest";
import { MAX_AREA_TITLE } from "./areas";
import { resolveLayout, toSections, betweenRows, tabletPlaces, DEFAULT_SECTIONS, boardLayoutPatch, phoneFor, phoneRows, phoneWidgets, withWidgetsBack, withoutWidgets, type LayoutWidget } from "./layout";
import {
  settingsSchema,
  configSchema,
  layoutSchema,
  boardLayoutSchema,
  boardLayoutUpdateSchema,
  DEFAULT_INSTANCES,
} from "./schema";

// Instances named after their type, as a fresh config has.
const STOCK = DEFAULT_INSTANCES.map(({ id, type }) => ({ id, type }));

describe("resolveLayout (#297)", () => {
  it("gives the stock arrangement for the stock rows and instances", () => {
    const out = resolveLayout(DEFAULT_SECTIONS, STOCK);
    expect(out.map((w) => w.id)).toEqual(STOCK.map((w) => w.id));
    expect(out.find((w) => w.id === "notes")).toEqual({ id: "notes", type: "notes", span: 8, hidden: true });
  });

  it("binds each row to its instance and type, in saved order", () => {
    const out = resolveLayout(
      [
        { widget: "n2", span: 6, hidden: false },
        { widget: "n1", span: 12, hidden: true },
      ],
      [
        { id: "n1", type: "notes" },
        { id: "n2", type: "notes" },
      ]
    );
    expect(out).toEqual([
      { id: "n2", type: "notes", span: 6, hidden: false },
      { id: "n1", type: "notes", span: 12, hidden: true },
    ]);
  });

  it("appends every instance no row places, hidden at its type's default span", () => {
    const out = resolveLayout([{ widget: "apps", span: 24, hidden: false }], [
      { id: "apps", type: "apps" },
      { id: "notes-2", type: "notes" },
    ]);
    expect(out[1]).toEqual({ id: "notes-2", type: "notes", span: 8, hidden: true });
  });

  it("skips rows for missing instances and repeats, and fixes bad values", () => {
    const out = resolveLayout(
      [
        { widget: "gone", span: 6, hidden: false },
        { widget: "apps", span: 25, hidden: "no" },
        { widget: "apps", span: 6, hidden: false },
        { span: 6 },
      ],
      [{ id: "apps", type: "apps" }]
    );
    expect(out).toEqual([{ id: "apps", type: "apps", span: 24, hidden: false }]);
  });

  it("keeps valid placement tweaks and drops invalid ones", () => {
    const inst = [
      { id: "a", type: "apps" as const },
      { id: "b", type: "bookmarks" as const },
    ];
    const [a, b] = resolveLayout(
      [
        { widget: "a", span: 24, cards: 4, hideLabel: true, height: 320, space: { top: 24, bottom: 16 } },
        { widget: "b", span: 24, cards: 0, hideLabel: "yes", height: 50, space: { left: 8, right: 0, top: 99999 } },
      ],
      inst
    );
    expect(a).toMatchObject({ cards: 4, hideLabel: true, height: 320, space: { top: 24, bottom: 16 } });
    expect(b).toEqual({ id: "b", type: "bookmarks", span: 24, hidden: false, space: { left: 8 } });
  });

  it("round-trips through toSections", () => {
    const out = resolveLayout(DEFAULT_SECTIONS, STOCK);
    expect(resolveLayout(toSections(out), STOCK)).toEqual(out);
    expect(toSections(out)[0]).toEqual({ widget: "greeting", span: 16, hidden: false });
  });
});

describe("layout schema", () => {
  it("a fresh config has one public home board with the full widget catalog", () => {
    const config = configSchema.parse({});
    expect(config.boards).toHaveLength(1);
    expect(config.boards[0]).toMatchObject({ id: "home", name: "Home", visibility: "public" });
    expect(config.boards[0].layout.sections).toEqual(DEFAULT_SECTIONS);
    expect(config.boards[0].layout).not.toHaveProperty("columns");
    expect(settingsSchema.parse({}).layout).toEqual({ scale: 100, gap: 32, topGap: 64 });
  });

  it("parses spans as-is and re-parses idempotently (pre-24 shapes are the migration's job)", () => {
    const once = boardLayoutSchema.parse({
      sections: [{ widget: "apps", span: 7 }],
      columns: 24,
    });
    expect(once.sections).toEqual([{ widget: "apps", span: 7 }]);
    // Re-parsing the output (as writeConfig does) is a no-op.
    expect(boardLayoutSchema.parse(once)).toEqual(once);
  });

  it("keeps a valid scale and coerces an out-of-range one to the default", () => {
    expect(layoutSchema.parse({ scale: 120 }).scale).toBe(120);
    expect(layoutSchema.parse({ scale: 500 }).scale).toBe(100);
    expect(layoutSchema.parse({ scale: "big" }).scale).toBe(100);
  });

  it("keeps a valid cards override and drops an invalid one", () => {
    const parsed = boardLayoutSchema.parse({
      sections: [
        { widget: "apps", span: 24, cards: 3 },
        { widget: "bookmarks", span: 24, cards: 9 },
      ],
      columns: 24,
    });
    expect(parsed.sections[0]).toEqual({ widget: "apps", span: 24, cards: 3 });
    expect(parsed.sections[1]).toEqual({ widget: "bookmarks", span: 24 });
  });

  it("keeps a valid per-side space and drops one with no valid side", () => {
    const parsed = boardLayoutSchema.parse({
      sections: [
        { widget: "apps", span: 24, space: { top: 24, bottom: 16 } },
        { widget: "feed", span: 24, space: { top: 0 } }, // no valid side — dropped
      ],
      columns: 24,
    });
    expect(parsed.sections[0]).toEqual({
      widget: "apps",
      span: 24,
      space: { top: 24, bottom: 16 },
    });
    expect(parsed.sections[1]).toEqual({ widget: "feed", span: 24 });
  });

  it("keeps hidden absent when a stored entry omits it, present when not", () => {
    const parsed = boardLayoutSchema.parse({
      sections: [
        { widget: "apps", span: 6 },
        { widget: "search", span: 12, hidden: true },
      ],
    });
    expect("hidden" in parsed.sections[0]).toBe(false);
    expect(parsed.sections[1].hidden).toBe(true);
  });

  it("drops only the malformed rows, keeping the good ones", () => {
    const parsed = boardLayoutSchema.parse({
      sections: [
        { id: "apps" }, // the v2 shape: no `widget`
        { widget: "apps", span: 6 },
        "garbage",
      ],
      columns: 24,
    });
    expect(parsed.sections).toEqual([{ widget: "apps", span: 6 }]);
    // The resolver then adds every unplaced instance around what survived.
    const resolved = resolveLayout(parsed.sections, STOCK);
    expect(resolved.map((w) => w.id).sort()).toEqual(STOCK.map((w) => w.id).sort());
  });

  it("boardLayoutUpdateSchema bounds every row value and the page-level ones", () => {
    const good = {
      sections: [
        {
          widget: "apps",
          span: 13,
          hidden: false,
          cards: 4,
          hideLabel: true,
          height: 320,
          space: { top: 24, bottom: 40 },
        },
      ],
      gap: 48,
    };
    const parsed = boardLayoutUpdateSchema.safeParse(good);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.sections?.[0].hideLabel).toBe(true);
    expect(parsed.data?.sections?.[0].height).toBe(320);
    expect(parsed.data?.sections?.[0].space).toEqual({ top: 24, bottom: 40 });
    expect(parsed.data?.gap).toBe(48);
    // Left out, the scale stays as stored.
    expect(parsed.data?.scale).toBeUndefined();
    for (const bad of [
      { sections: [{ widget: "apps", span: 0, hidden: false }] },
      { sections: [{ widget: "apps", span: 25, hidden: false }] },
      { sections: [{ id: "apps", span: 6, hidden: false }] }, // v2 shape rejected
      { sections: [{ widget: "apps", span: 6, hidden: false, cards: 5 }] },
      { sections: [{ widget: "apps", span: 6, hidden: false, height: 40 }] }, // below min
      { sections: [{ widget: "apps", span: 6, hidden: false, space: { top: 0 } }] }, // side below min
      { sections: [{ widget: "apps", span: 6, hidden: false, space: { top: 99999 } }] }, // side above max
      { sections: [], scale: 500 },
      { sections: [], gap: 999 }, // gap out of range
    ]) {
      expect(boardLayoutUpdateSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe("boardLayoutPatch (#396)", () => {
  it("sends the rows, and a page-level value only when the editor changed it", () => {
    const rows = [{ id: "n1", type: "notes", span: 2 }];
    const loaded = { sections: [], scale: 100, gap: 16, topGap: 24 };
    expect(boardLayoutPatch(loaded, { sections: rows, scale: 100, gap: 16, topGap: 24 })).toEqual({ sections: rows });
    expect(boardLayoutPatch(loaded, { sections: rows, scale: 110, gap: 16, topGap: 0 })).toEqual({
      sections: rows,
      scale: 110,
      topGap: 0,
    });
  });

  // A tab opened before a phone had a list of its own took it away.
  it("sends the phone's own list only when it changed, and null when it's gone (#828)", () => {
    const loaded = { sections: [{ id: "n1" }], scale: 100, gap: 16, topGap: 24 };
    const phone = [{ widget: "n1" }];
    // Alone: the wide screen's rows may have changed in another tab.
    expect(boardLayoutPatch(loaded, { ...loaded, phone })).toEqual({ phone });
    expect(boardLayoutPatch({ ...loaded, phone }, loaded)).toEqual({ phone: null });
    expect(boardLayoutPatch({ ...loaded, phone }, { ...loaded, phone: [...phone] })).toEqual({});
    expect(boardLayoutPatch(loaded, { ...loaded, sections: [] })).toEqual({ sections: [] });
    // What a failed save may have stored goes again, though it's back to what was loaded.
    expect(boardLayoutPatch(loaded, loaded, [{ ...loaded, phone, gap: 20 }])).toEqual({ phone: null, gap: 16 });
    // The server lists a row's values in an order of its own.
    const row = (r: object) => ({ ...loaded, sections: [r] });
    expect(boardLayoutPatch(row({ id: "n1", height: 9, space: { top: 1 } }), row({ id: "n1", space: { top: 1 }, height: 9 }))).toEqual({});
  });
});

describe("a phone's own arrangement (#828)", () => {
  const card = (id: string, hidden = false): LayoutWidget => ({ id, type: "notes", span: 8, hidden });
  const board = [card("a"), card("b"), card("c"), card("tray", true)];
  const said = (list: LayoutWidget[]) => list.map((w) => (w.hidden ? `-${w.id}` : w.id)).join(" ");

  it("is the board's own order with no list, less what the board doesn't show", () => {
    expect(said(phoneWidgets(board, undefined))).toBe("a b c");
    expect(said(phoneWidgets(board, []))).toBe("a b c");
  });

  it("goes by the list, then the cards it doesn't name", () => {
    expect(said(phoneWidgets(board, [{ widget: "c" }, { widget: "a", hidden: true }]))).toBe("c -a b");
  });

  it("never shows a card the board doesn't, nor one that's gone, nor one twice", () => {
    expect(said(phoneWidgets(board, [{ widget: "tray" }, { widget: "gone" }, { widget: "b" }, { widget: "b", hidden: true }]))).toBe("b a c");
  });

  it("stores the order and what's hidden, and nothing else of a card", () => {
    expect(phoneRows(board, undefined, [card("c"), card("a", true), card("b")])).toEqual([{ widget: "c" }, { widget: "a", hidden: true }, { widget: "b" }]);
  });

  it("has no list of its own once it's as the board has it", () => {
    expect(phoneRows(board, [{ widget: "c" }], [card("a"), card("b"), card("c")])).toBeUndefined();
    expect(phoneRows(board, undefined, [card("a"), card("b"), card("c", true)])).toBeDefined();
  });

  it("keeps the place of a card the board has hidden since", () => {
    const before = [{ widget: "b" }, { widget: "tray", hidden: true }, { widget: "a" }, { widget: "gone" }];
    expect(phoneRows(board, before, [card("c"), card("b"), card("a")])).toEqual([
      { widget: "c" },
      { widget: "b" },
      { widget: "tray", hidden: true },
      { widget: "a" },
    ]);
  });

  it("tells a viewer nothing of a card they aren't given", () => {
    const phone = [{ widget: "payroll", hidden: true }, { widget: "a" }];
    expect(phoneFor(phone, new Set(["a", "b"]))).toEqual([{ widget: "a" }]);
    expect(phoneFor(phone, new Set(["b"]))).toBeUndefined();
    expect(phoneFor(undefined, new Set(["a"]))).toBeUndefined();
  });

  it("loses a deleted card, and the list with its last one", () => {
    const layout = { sections: [{ widget: "a" }, { widget: "b" }], phone: [{ widget: "b" }] };
    expect(withoutWidgets(layout, new Set(["a"]))).toEqual({ sections: [{ widget: "b" }], phone: [{ widget: "b" }] });
    expect(withoutWidgets(layout, new Set(["b"]))).toEqual({ sections: [{ widget: "a" }] });
  });

  it("is read leniently: a bad row is left out, and a bad list is none", () => {
    const read = (phone: unknown) => boardLayoutSchema.parse({ sections: [], phone }).phone;
    expect(read([{ widget: "a", hidden: "yes" }, { hidden: true }, { widget: "b", hidden: true }, { widget: "c", hidden: false }])).toEqual([
      { widget: "a" },
      { widget: "b", hidden: true },
      { widget: "c" },
    ]);
    expect(read("a, b")).toEqual([]);
    expect(read(undefined)).toBeUndefined();
  });

  it("is taken strictly from the editor", () => {
    expect(boardLayoutUpdateSchema.safeParse({ sections: [], phone: [{ widget: "a", hidden: "yes" }] }).success).toBe(false);
    expect(boardLayoutUpdateSchema.safeParse({ sections: [], phone: null }).success).toBe(true);
  });
});

describe("a board's sections (#829)", () => {
  const instances = ["a", "b", "c", "d"].map((id) => ({ id, type: "notes" as const }));
  const rows = [{ widget: "a", area: "s" }, { widget: "b" }, { widget: "c", area: "s" }, { widget: "d", area: "gone" }];
  const areas = [{ id: "s", title: "Films" }];

  it("come together where the first card is, and one that isn't there holds nothing", () => {
    const cards = resolveLayout(rows, instances, areas);
    expect(cards.map((w) => [w.id, w.area])).toEqual([["a", "s"], ["c", "s"], ["b", undefined], ["d", undefined]]);
    expect(toSections(cards)[0]).toMatchObject({ widget: "a", area: "s" });
    // A board with none is as it always was.
    expect(resolveLayout(rows, instances).map((w) => [w.id, w.area])).toEqual(["a", "b", "c", "d"].map((id) => [id, undefined]));
  });

  it("stay whole on a phone with an order of its own, at the first of their cards there", () => {
    const cards = resolveLayout(rows, instances, areas);
    const ids = (phone: { widget: string; hidden?: true }[]) => phoneWidgets(cards, phone).filter((w) => !w.hidden).map((w) => w.id).join("");
    expect(ids([{ widget: "b" }, { widget: "c" }, { widget: "d" }, { widget: "a" }])).toBe("bcad");
    expect(ids([{ widget: "a", hidden: true }, { widget: "b" }, { widget: "d" }, { widget: "c" }])).toBe("bdc");
  });

  it("go with their last card, and are sent only when changed", () => {
    const layout = { sections: [{ widget: "a", area: "s" }, { widget: "b" }], areas };
    expect(withoutWidgets(layout, new Set(["b"]))).toEqual({ sections: [{ widget: "a", area: "s" }], areas });
    expect(withoutWidgets(layout, new Set(["a"]))).toEqual({ sections: [{ widget: "b" }] });
    const page = { sections: [], scale: 100, gap: 32, topGap: 64 };
    expect(boardLayoutPatch({ ...page, areas }, { ...page, areas: [{ id: "s", title: "Films" }] })).toEqual({});
    expect(boardLayoutPatch({ ...page, areas }, { ...page, areas: [{ id: "s", title: "Cinema" }] })).toEqual({ areas: [{ id: "s", title: "Cinema" }] });
    expect(boardLayoutPatch({ ...page, areas }, page)).toEqual({ areas: null });
  });

  it("are read leniently from the file, and taken strictly from the editor", () => {
    const read = (list: unknown) => boardLayoutSchema.parse({ sections: [], areas: list }).areas;
    expect(read([{ id: "a", title: "  Films " }, { id: "b" }, { title: "No id" }, { id: "c", title: "x".repeat(99), collapsed: "yes" }, { id: "d", title: "D", collapsed: true }])).toEqual([
      { id: "a", title: "Films" },
      { id: "b", title: "New section" },
      { id: "c", title: "x".repeat(MAX_AREA_TITLE) },
      { id: "d", title: "D", collapsed: true },
    ]);
    expect(read([{ id: "y", title: 2026 }, { id: "n", title: null }, { id: "l".repeat(65), title: "Too long an id to save" }])).toEqual([
      { id: "y", title: "2026" },
      { id: "n", title: "New section" },
    ]);
    expect(read("Films")).toEqual([]);
    expect(read(undefined)).toBeUndefined();
    const takes = (list: unknown) => boardLayoutUpdateSchema.safeParse({ areas: list }).success;
    expect([[{ id: "a", title: " " }], [{ id: "a", title: "x".repeat(99) }], [{ title: "A" }], Array.from({ length: 129 }, (_, i) => ({ id: `${i}`, title: "A" }))].map(takes)).toEqual([false, false, false, false]);
    // More than the editor makes, as a config.yaml can have, is still saved.
    expect([[{ id: "a", title: "A", collapsed: true }], null, Array.from({ length: 40 }, (_, i) => ({ id: `${i}`, title: "A" }))].map(takes)).toEqual([true, true, true]);
  });
});

// #1173: on a tablet held upright every card was the board's full width, two
// thirds of a tile's empty.
describe("tabletPlaces", () => {
  const at = (...spans: number[]) => tabletPlaces(spans.map((span) => ({ span }))).map((p) => `${p.span}${p.fill ? "+" : ""}`);
  it("puts two cards side by side that are at most half of a wide screen", () => {
    expect(at(24, 12, 12, 24)).toEqual(["2", "1", "1+", "2"]);
    expect(at(14, 10, 8, 8, 13)).toEqual(["2", "1", "1", "1+", "2"]);
  });
  it("leaves one alone between wider ones the whole row", () => {
    expect(at(14, 10, 24, 8)).toEqual(["2", "2", "2", "2"]);
    expect(at()).toEqual([]);
  });
  it("lets the last of several fill a row only over a wider one", () => {
    expect(at(8, 8, 8)).toEqual(["1", "1", "1"]);
  });
});

describe("betweenRows", () => {
  const at = (...spans: number[]) => betweenRows(spans.map((span) => ({ span })));
  it("is before each row's first, and at the end", () => {
    expect(at()).toEqual([0]);
    expect(at(8, 8, 8, 24, 12, 12)).toEqual([0, 3, 4, 6]);
    // Two that don't fill their row, and one that's too wide for what's left.
    expect(at(8, 8, 12)).toEqual([0, 2, 3]);
    expect(at(8)).toEqual([0, 1]);
    expect(at(30, 0)).toEqual([0, 1, 2]);
  });
});

// #1527
describe("widgets put back where they were", () => {
  const row = (widget: string, area?: string) => ({ widget, ...(area && { area }) });
  const was = {
    sections: [row("a"), row("b", "s"), row("c", "s"), row("d"), row("e")],
    areas: [{ id: "s", title: "S" }],
    phone: [{ widget: "c" }, { widget: "e", hidden: true }],
  };
  const back = (gone: string[], change = (l: typeof was) => l) => withWidgetsBack(change(withoutWidgets(was, new Set(gone))), was, new Set(gone));

  it("undoes withoutWidgets, whichever went", () => {
    for (const gone of [["a"], ["e"], ["b", "c"], ["c", "e"], ["a", "b", "c", "d", "e"]]) expect(back(gone)).toEqual(was);
  });

  it("goes by what each came after, in an arrangement changed since", () => {
    const moved = back(["b", "c"], (l) => ({ ...l, sections: [row("e"), row("a"), row("d"), row("new")] }));
    expect(moved.sections).toEqual([row("e"), row("a"), row("b", "s"), row("c", "s"), row("d"), row("new")]);
    expect(moved.areas).toEqual(was.areas);
    // A phone that follows the board by now still does.
    expect(back(["c"], ({ phone: _phone, ...l }) => (void _phone, l as typeof was))).not.toHaveProperty("phone");
  });
});
