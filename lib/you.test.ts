import { describe, it, expect } from "vitest";
import { youHref } from "./you";

describe("youHref (#638)", () => {
  it("names the section and carries the rest of the query along", () => {
    expect(youHref()).toBe("/you");
    expect(youHref({}, "look")).toBe("/you?section=look");
    expect(youHref({ change: "1", section: "tokens" }, "sign-in")).toBe("/you?section=sign-in&change=1");
    expect(youHref({ provider: "connected", x: ["a", "b"] }, "sign-in")).toBe("/you?section=sign-in&provider=connected&x=a&x=b");
  });
});
