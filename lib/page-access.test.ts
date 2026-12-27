import { describe, expect, it } from "vitest";
import { requirePage } from "./page-access";
import type { Access, Permission } from "./permissions";

// The calendar and the reading page, opened by address (#1183).
const access = (who: Access["who"], ...can: Permission[]): Access => ({ who, can: new Set(can) });
const opened = (mine: Access, members: Access) => {
  try {
    requirePage({ access: mine, signedInAccess: members }, "calendarPage", "/calendar?month=2027-01");
    return "open";
  } catch (e) {
    return (e as { digest: string }).digest;
  }
};

describe("a page a permission set gives", () => {
  it("opens for whoever has it", () => {
    expect(opened(access("visitor", "calendarPage"), access("member"))).toBe("open");
    expect(opened(access("member", "calendarPage"), access("member"))).toBe("open");
  });
  it("asks a visitor to sign in, and comes back, where signing in would open it", () => {
    expect(opened(access("visitor"), access("member", "calendarPage"))).toContain(";/login?next=%2Fcalendar%3Fmonth%3D2027-01;");
  });
  it("isn't there for anyone else", () => {
    expect(opened(access("visitor"), access("member"))).toMatch(/;404$/);
    // Someone signed in is never sent to sign in: another group's set may have it.
    expect(opened(access("member"), access("member", "calendarPage"))).toMatch(/;404$/);
  });
});
