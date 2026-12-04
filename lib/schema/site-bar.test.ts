import { describe, it, expect } from "vitest";
import { settingsSchema, settingsInputSchema } from "../schema";

// The site bar's settings (#640, #672).
describe("the site bar's settings", () => {
  it("puts the search field in the middle unless the config says otherwise", () => {
    expect(settingsSchema.parse({}).siteBar).toEqual({ backdrop: "fade", searchAlign: "center" });
    expect(settingsSchema.parse({ siteBar: { searchAlign: "right" } }).siteBar.searchAlign).toBe("right");
  });

  it("reads a place it doesn't know as the middle, rather than failing the load", () => {
    expect(settingsSchema.parse({ siteBar: { searchAlign: "top" } }).siteBar.searchAlign).toBe("center");
  });

  it("takes a place from the admin, and only one of the three", () => {
    expect(settingsInputSchema.safeParse({ siteBar: { searchAlign: "left" } }).success).toBe(true);
    expect(settingsInputSchema.safeParse({ siteBar: { searchAlign: "top" } }).success).toBe(false);
  });
});
