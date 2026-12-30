import { describe, it, expect } from "vitest";
import { adminsFirst } from "../visibility";
import { WIDGET_DEFS } from "../widgets/defs";
import { newInstance, widgetInstanceSchema, widgetInstanceUpdateSchema } from "./instances";
import { weatherPlace, weatherSchema } from "./widgets";

describe("weatherPlace", () => {
  // #762: a new install's weather, with no IP guess, named no place.
  it("names the default location while the coordinates are still its own", () => {
    expect(weatherPlace(weatherSchema.parse({}))).toBe("Washington, District of Columbia, US");
  });

  it("keeps a picked name, and leaves other coordinates without one unnamed", () => {
    expect(weatherPlace({ latitude: 41.88, longitude: -87.63, place: "Chicago, Illinois, US" })).toBe("Chicago, Illinois, US");
    expect(weatherPlace({ latitude: 41.88, longitude: -87.63, place: "" })).toBe("");
  });
});

// A widget saved without a setting a later version added, by a script or a
// page left open over the update, was refused (#1226).
describe("a widget as 3.8 saved it", () => {
  it.each([
    { id: "sky", type: "weather" },
    { id: "news", type: "feed", title: "News", urls: ["https://example.com/feed"], count: 8, summaries: false },
    { id: "family", type: "calendar", url: "", count: 5, homeView: "agenda", hideWhenEmpty: false, username: "", password: "" },
  ])("still saves: $type", (w) => {
    expect(widgetInstanceUpdateSchema.safeParse(w).error).toBeUndefined();
  });
});

// #1235: who sees a card.
describe("a card's Who sees it", () => {
  const read = (type: string, visibility?: unknown) => widgetInstanceSchema.parse({ id: "x", type, ...(visibility === undefined ? {} : { visibility }) }).visibility;

  it.each(WIDGET_DEFS.map((d) => d.id))("is everyone's, or the admins' for one that starts as theirs, and the admins' when it can't be read: %s", (type) => {
    expect(read(type)).toBe(adminsFirst(type) ? "admin" : undefined);
    expect(["public", "members", "admin"].map((v) => read(type, v))).toEqual(["public", "members", "admin"]);
    expect(["member", "Everyone", "", null, true, ["members"], { members: true }].map((v) => read(type, v))).toEqual(Array(7).fill("admin"));
    // Left out of what's saved, and a slip refused rather than taken.
    expect(newInstance(type, "x")).toHaveProperty("type", type);
    expect("visibility" in newInstance(type, "x")).toBe(adminsFirst(type));
    expect(widgetInstanceUpdateSchema.safeParse({ ...newInstance(type, "x"), visibility: "member" }).success).toBe(false);
  });
});
