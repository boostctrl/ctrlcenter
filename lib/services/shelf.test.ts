import { describe, expect, it } from "vitest";
import { namedApart } from "./shelf";

describe("namedApart", () => {
  const names = (...found: [string, "films" | "shows" | "films and shows"][]) => namedApart(found.map(([name, holds], i) => ({ id: String(i), name, holds }))).map((l) => l.name);

  it("leaves names that differ as they are", () => {
    expect(names(["Movies", "films"], ["TV Shows", "shows"])).toEqual(["Movies", "TV Shows"]);
  });
  it("says what's in those of one name, and numbers those that hold the same (#1478)", () => {
    expect(names(["Kids", "films"], ["Movies", "films"], ["kids", "shows"])).toEqual(["Kids (films)", "Movies", "kids (shows)"]);
    expect(names(["Kids", "films"], ["Kids", "shows"], ["Kids", "films"], ["Kids", "films and shows"])).toEqual(["Kids (films 1)", "Kids (shows)", "Kids (films 2)", "Kids (films and shows)"]);
  });
});
