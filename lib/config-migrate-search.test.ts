import { describe, it, expect } from "vitest";
import { retireSearchWidget } from "./config-migrate-search";
import { migrateConfig } from "./config-migrate";

// Search moves into the site bar (#640): the widget and its rows go.
const v3 = {
  schemaVersion: 3,
  settings: { search: { engine: "brave", bangs: [{ key: "gh", url: "https://github.com/search?q=%s" }] } },
  widgets: [
    { id: "greeting", type: "greeting" },
    { id: "search", type: "search" },
    { id: "search-2", type: "search", title: "Find" },
    { id: "notes", type: "notes", content: "hi" },
  ],
  boards: [
    { id: "home", name: "Home", layout: { sections: [{ widget: "greeting", span: 16 }, { widget: "search", span: 24 }, { widget: "notes", span: 8 }] } },
    { id: "media", name: "Media", layout: { sections: [{ widget: "search-2", span: 12 }] } },
    { id: "plain", name: "Plain", layout: { sections: [{ widget: "notes", span: 8 }] } },
  ],
};

describe("retireSearchWidget (#640)", () => {
  it("drops every search instance and the rows that place one, and nothing else", () => {
    const { value, changed } = retireSearchWidget(v3);
    expect(changed).toBe(true);
    const out = value as typeof v3;
    expect(out.widgets.map((w) => w.id)).toEqual(["greeting", "notes"]);
    expect(out.boards[0].layout.sections.map((s) => s.widget)).toEqual(["greeting", "notes"]);
    expect(out.boards[1].layout.sections).toEqual([]);
    // A board with no search row is the same object, untouched.
    expect(out.boards[2]).toBe(v3.boards[2]);
    // The search settings were the site's and stay.
    expect(out.settings).toBe(v3.settings);
  });

  it("is a no-op the second time, and on a config without one", () => {
    const once = retireSearchWidget(v3).value;
    expect(retireSearchWidget(once)).toEqual({ value: once, changed: false });
    expect(retireSearchWidget({ widgets: [] }).changed).toBe(false);
    expect(retireSearchWidget("nope").changed).toBe(false);
  });

  it("runs in the chain and leaves the file at schema 3, so 3.4 still reads it", () => {
    const { value, changed } = migrateConfig(v3);
    expect(changed).toBe(true);
    expect((value as { schemaVersion: number }).schemaVersion).toBe(3);
    expect((value as typeof v3).widgets.some((w) => w.type === "search")).toBe(false);
  });

  it("retires the search card a 2.x file's migration to boards gives it", () => {
    const { value } = migrateConfig({ settings: { title: "Old" } });
    const out = value as { widgets: { type: string }[]; boards: { layout: { sections: { widget: string }[] } }[] };
    expect(out.widgets.some((w) => w.type === "search")).toBe(false);
    expect(out.boards[0].layout.sections.some((s) => s.widget === "search")).toBe(false);
  });
});
