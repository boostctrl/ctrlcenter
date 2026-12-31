import { describe, expect, it } from "vitest";
import { tooMany } from "./too-many";

// "Try again later" said nothing of when, and each try before then was refused.
describe("tooMany", () => {
  it("says how long to wait, rounded up, and what else to know", async () => {
    const said = async (seconds: number, more?: Parameters<typeof tooMany>[1]) => (await tooMany(seconds, more).json()) as { error: string; totpRequired?: true };
    expect((await said(20)).error).toBe("Too many attempts. Try again in 1 minute.");
    expect((await said(301)).error).toBe("Too many attempts. Try again in 6 minutes.");
    expect((await said(2 * 60 * 60 + 1)).error).toBe("Too many attempts. Try again in 3 hours.");
    expect(await said(300, { what: "wrong codes", note: "One more wrong code signs you out.", totpRequired: true })).toEqual({
      error: "Too many wrong codes. Try again in 5 minutes. One more wrong code signs you out.",
      totpRequired: true,
    });
    const res = tooMany(301);
    expect([res.status, res.headers.get("Retry-After")]).toEqual([429, "301"]);
  });
});
