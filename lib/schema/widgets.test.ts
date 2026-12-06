import { describe, it, expect } from "vitest";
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
