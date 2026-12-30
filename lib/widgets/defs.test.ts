import { describe, it, expect } from "vitest";
import { isMediaCard } from "@/lib/media-access";
import { WIDGET_DEFS, WIDGET_IDS, emptyReason } from "./defs";
import { DEFAULT_INSTANCES, widgetInstanceSchema } from "../schema";
import { GRID_COLUMNS } from "../layout";

// The widget registry (#285).
describe("widget registry", () => {
  it("has unique ids, in table order", () => {
    expect(new Set(WIDGET_IDS).size).toBe(WIDGET_DEFS.length);
    expect([...WIDGET_IDS]).toEqual(WIDGET_DEFS.map((d) => d.id));
  });

  it("gives every widget a label, a palette blurb, an in-grid default span and an empty reason", () => {
    for (const d of WIDGET_DEFS) {
      expect(d.label.trim(), d.id).not.toBe("");
      expect(d.blurb.trim(), d.id).not.toBe("");
      expect(d.span, d.id).toBeGreaterThanOrEqual(1);
      expect(d.span, d.id).toBeLessThanOrEqual(GRID_COLUMNS);
      expect(emptyReason(d.id, { statusEnabled: false }).trim(), d.id).not.toBe("");
      // Said in the editor's tray, with Configure beside it (#1491).
      for (const statusEnabled of [true, false]) expect(emptyReason(d.id, { statusEnabled }), d.id).not.toContain("Boards & widgets");
    }
  });

  // With an address, it still said it had none (#1322).
  it("gives a calendar's own reason: no address, or nothing coming up", () => {
    expect(emptyReason("calendar", { statusEnabled: false, address: false })).toBe("No calendar address yet: add it in its settings.");
    expect(emptyReason("calendar", { statusEnabled: false, address: true })).toBe("Nothing’s coming up, and it’s set to hide then.");
    // Nor is anything known of one that's slow (#1374).
    expect(emptyReason("calendar", { statusEnabled: false, address: true, unanswered: true })).toBe(
      "It hadn’t answered when this page opened, and it’s set to hide when nothing’s coming up."
    );
  });

  it("has an instance schema for every widget type, and no other (#297)", () => {
    // One stock instance per type, but the types a config has to set up
    // first (an integration tile, #301; an API widget, #302; the Media
    // page's cards, #1202; Home Assistant's sensors, #1233), and the sky's
    // card, what needs a look and a to-do list, which are ones to add (#1229,
    // #1230, #1438).
    expect(DEFAULT_INSTANCES.map((w) => w.type)).toEqual(WIDGET_IDS.filter((id) => !["integration", "sensors", "api", "sky", "attention", "todo", "embed"].includes(id) && !isMediaCard(id)));
    for (const type of WIDGET_IDS) {
      expect(widgetInstanceSchema.safeParse({ id: "x", type }).success, type).toBe(true);
    }
    expect(widgetInstanceSchema.safeParse({ id: "x", type: "nope" }).success).toBe(false);
  });
});
