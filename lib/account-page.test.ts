import { describe, it, expect } from "vitest";
import { accountHref } from "./account-page";

describe("accountHref (#638, #698)", () => {
  it("names the section and carries the rest of the query along", () => {
    expect(accountHref()).toBe("/account");
    expect(accountHref({}, "look")).toBe("/account?section=look");
    expect(accountHref({ change: "1", section: "tokens" }, "sign-in")).toBe("/account?section=sign-in&change=1");
    expect(accountHref({ provider: "connected", x: ["a", "b"] }, "sign-in")).toBe("/account?section=sign-in&provider=connected&x=a&x=b");
  });

  // #698: an old link keeps its section, and one about signing in without
  // one opens on Sign-in, as /account's redirect did.
  it("keeps an old address's section, and opens one about signing in on Sign-in", () => {
    expect(accountHref({ section: "tokens" })).toBe("/account?section=tokens");
    expect(accountHref({ section: "nope" })).toBe("/account");
    expect(accountHref({ change: "1" })).toBe("/account?section=sign-in&change=1");
    expect(accountHref({ provider: "connected" })).toBe("/account?section=sign-in&provider=connected");
  });
});
