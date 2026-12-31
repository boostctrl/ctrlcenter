import { describe, expect, it } from "vitest";
import { ServiceError } from "./http";
import { namingUnset, unreadSaid, unsetSaid } from "./unset";
import { answeredElsewhere, serviceTrouble, wasAsked } from "../service-errors";

// A key held in a variable CtrlCenter wasn't given (#1506).
describe("a variable that isn't set", () => {
  it("is said in place of what the service made of an empty key", () => {
    for (const error of ["It asks for an API token: add one", "Invalid API key", "HTTP 401", "Set the token's secret", "Not a JSON response"])
      expect(unsetSaid(["PAPERLESS_TOKEN"], error)).toBe("The variable PAPERLESS_TOKEN isn't set: give it to CtrlCenter's container, as its sign-in is read from it");
    expect(unsetSaid(["A", "B", "C"], "HTTP 401")).toMatch(/^The variables A, B and C aren't set: give them to CtrlCenter's container/);
  });

  it("isn't, of one that doesn't answer or is down, nor with every variable set", () => {
    for (const error of ["Couldn't connect", "Timed out", "Name not found", "HTTP 503", "HTTP 429"]) {
      expect(unsetSaid(["A"], error)).toBe(error);
      expect(unreadSaid(["A"], error)).toBe(error);
    }
    expect(unsetSaid(undefined, "HTTP 401")).toBe("HTTP 401");
    expect(unreadSaid([], "HTTP 401")).toBe("HTTP 401");
  });

  it("is neither a key turned down nor another service's answer", () => {
    for (const said of [unsetSaid(["A"], "HTTP 401"), unreadSaid(["A"], "HTTP 401")]) {
      expect(serviceTrouble(said)).toBe("other");
      expect(wasAsked(said)).toBe(false);
      expect(answeredElsewhere(said)).toBe(false);
    }
  });

  it("is what a reading fails with, and nothing of a fault of our own", async () => {
    const cfg = { unset: ["A"] };
    await expect(namingUnset(cfg, async () => "read")).resolves.toBe("read");
    await expect(namingUnset(cfg, async () => { throw new ServiceError("Invalid API key"); })).rejects.toThrow(/^The variable A isn't set/);
    await expect(namingUnset(cfg, async () => { throw new TypeError("x is undefined"); })).rejects.toThrow("x is undefined");
  });
});
