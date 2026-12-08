import { describe, it, expect } from "vitest";
import { licenceMet } from "../scripts/notices.mjs";

describe("the licences the notices file complies with", () => {
  it("reads an expression's AND, OR and parentheses", () => {
    expect(licenceMet("MIT")).toBe(true);
    expect(licenceMet("(MIT OR Apache-2.0) AND ISC")).toBe(true);
    expect(licenceMet("MIT OR GPL-2.0")).toBe(true);
    expect(licenceMet("MIT AND GPL-2.0 OR ISC")).toBe(true);
  });

  // #838: the parentheses were dropped, so this passed on Apache 2.0 alone.
  it("needs both sides of an AND, whatever is grouped", () => {
    expect(licenceMet("LGPL-3.0 AND (MIT OR Apache-2.0)")).toBe(false);
    expect(licenceMet("(MIT OR Apache-2.0) AND LGPL-3.0")).toBe(false);
  });

  it("refuses what it can't read, an exception, or a licence off the list", () => {
    for (const e of ["", "(MIT", "MIT AND", "GPL-2.0 WITH Classpath-exception-2.0", "BlueOak-1.0.0"]) expect(licenceMet(e)).toBe(false);
  });
});
