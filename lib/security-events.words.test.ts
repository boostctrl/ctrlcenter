import { describe, expect, it } from "vitest";
import { accountChangeWords } from "./security-events";

// #1403: making a member an admin was "Account changed: sam", like a new name.
describe("what an account's change says", () => {
  const sam = { id: "sam", role: "member" as const, enabled: true, groups: ["family"] };

  it("names the role, the groups and being disabled, as they are and were", () => {
    expect(accountChangeWords(sam, { ...sam, role: "admin" })).toBe("sam; now an admin (was a member)");
    expect(accountChangeWords(sam, { ...sam, groups: ["kids", "family"], enabled: false })).toBe("sam; disabled; groups now family, kids (were family)");
    expect(accountChangeWords({ ...sam, groups: [], enabled: false }, sam)).toBe("sam; enabled; groups now family (were none)");
  });

  it("is the account alone for anything else", () => {
    expect(accountChangeWords(sam, { ...sam })).toBe("sam");
  });
});
