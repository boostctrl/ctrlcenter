import { describe, it, expect } from "vitest";
import { secondFactorSummary, signInLine } from "@/lib/sign-in-summary";
import {
  BLANK_ACCOUNT,
  accountSummaries,
  draftOfAccount,
  expiresIn,
  groupRemovalEffects,
  initials,
  newAccountPayload,
  newAccountProblem,
  newAccountSummaries,
  sharedText,
  type Account,
} from "./peopleView";

// The accounts and groups as the page words them (#590).
const account = (over: Partial<Account> = {}): Account => ({
  id: "sam",
  name: "Sam Patel",
  role: "member",
  enabled: true,
  groups: ["family"],
  totp: false,
  mustChangePassword: false,
  requireTwoFactor: false,
  passkeys: 0,
  passkeyList: [],
  hasPassword: true,
  invite: null,
  createdAt: "",
  lastSignInAt: "",
  sessions: 0,
  ...over,
});
const facts = (over: Partial<Account> = {}) => signInLine(account(over));

describe("how an account signs in (#575)", () => {
  it("names what it has, and counts a passkey as two-factor", () => {
    expect(facts()).toEqual({ text: "Password only", warn: false });
    expect(facts({ totp: true })).toEqual({ text: "Authenticator", warn: false });
    expect(facts({ passkeys: 1 })).toEqual({ text: "1 passkey", warn: false });
    expect(facts({ totp: true, passkeys: 2 })).toEqual({ text: "Authenticator and 2 passkeys", warn: false });
  });

  it("says when two-factor is required, and warns only while there is none", () => {
    expect(facts({ requireTwoFactor: true })).toEqual({ text: "Two-factor required, not set up", warn: true });
    // A passkey satisfies it: no more "must set up 2FA".
    expect(facts({ requireTwoFactor: true, passkeys: 1 })).toEqual({ text: "1 passkey · required", warn: false });
    expect(facts({ requireTwoFactor: true, totp: true })).toEqual({ text: "Authenticator · required", warn: false });
  });

  it("puts what stops it signing in first", () => {
    expect(facts({ enabled: false, totp: true })).toEqual({ text: "Disabled", warn: true });
    expect(facts({ hasPassword: false, invite: { purpose: "invite", expiresAt: 1 } })).toEqual({ text: "Invite not used yet", warn: false });
    expect(facts({ hasPassword: false })).toEqual({ text: "No way to sign in: send an invite link", warn: true });
    // A passkey signs in without a password.
    expect(facts({ hasPassword: false, passkeys: 1 })).toEqual({ text: "1 passkey", warn: false });
    expect(facts({ totp: true, invite: { purpose: "reset", expiresAt: 1 } }).text).toBe("Authenticator · reset link sent");
  });

  it("sums the second factor up for the account's own page", () => {
    expect(secondFactorSummary(false, 0)).toEqual({ text: "Two-factor off", on: false });
    expect(secondFactorSummary(true, 0)).toEqual({ text: "Two-factor on: authenticator app", on: true });
    // A passkey isn't a second factor for the password (#620), unless an
    // admin requires two-factor, which holds a password sign-in (#575).
    expect(secondFactorSummary(false, 1)).toEqual({ text: "Two-factor off: a passkey, but the password still signs in alone", on: false });
    expect(secondFactorSummary(false, 1, true)).toEqual({ text: "Two-factor on: a passkey", on: true });
    expect(secondFactorSummary(true, 3)).toEqual({ text: "Two-factor on: authenticator app, and 3 passkeys", on: true });
  });
});

describe("an account's row and editor", () => {
  it("makes initials from the name, else the sign-in name", () => {
    expect(initials({ id: "sam", name: "Sam Patel" })).toBe("SP");
    expect(initials({ id: "sam", name: "" })).toBe("SA");
    expect(initials({ id: "jo.lee", name: "" })).toBe("JL");
    expect(initials({ id: "x", name: "Cher" })).toBe("CH");
  });

  it("gives each section a line on what it holds", () => {
    const a = account({ totp: true, sessions: 2 });
    expect(accountSummaries(a, draftOfAccount(a), 1)).toEqual({ profile: "Member · family", signIn: "Authenticator", sessions: "2 sessions · 1 token" });
    // The draft's own choices show before they are saved.
    expect(accountSummaries(a, { ...draftOfAccount(a), role: "admin", groups: [], requireTwoFactor: true }, null)).toEqual({
      profile: "Admin · no groups",
      signIn: "Authenticator · required",
      sessions: "2 sessions",
    });
  });
});

describe("a new account", () => {
  it("starts as a member invited by link", () => {
    expect(newAccountSummaries(BLANK_ACCOUNT)).toEqual({ profile: "Member · no groups", access: "Invite link" });
    expect(newAccountSummaries({ ...BLANK_ACCOUNT, access: "password", requireTwoFactor: true }).access).toBe("First password · two-factor required");
  });

  it("needs a sign-in name that is a slug and isn't taken", () => {
    expect(newAccountProblem(BLANK_ACCOUNT, [])).toBe("It needs a sign-in name.");
    expect(newAccountProblem({ ...BLANK_ACCOUNT, id: "Sam Patel" }, [])).toBe("A sign-in name is lowercase letters, digits, dots, dashes or underscores.");
    expect(newAccountProblem({ ...BLANK_ACCOUNT, id: " SAM " }, ["sam"])).toBe("There is already an account called sam.");
    expect(newAccountProblem({ ...BLANK_ACCOUNT, id: " Kim " }, ["sam"])).toBeNull();
  });

  it("needs a first password only when one is to be handed over", () => {
    expect(newAccountProblem({ ...BLANK_ACCOUNT, id: "kim", access: "password", password: "short" }, [])).toBe("A first password needs at least 12 characters.");
    expect(newAccountProblem({ ...BLANK_ACCOUNT, id: "kim", access: "password", password: "kim-secret-12345" }, [])).toBeNull();
  });

  it("sends an invite or a first password, never both", () => {
    expect(newAccountPayload({ ...BLANK_ACCOUNT, id: " Kim ", name: " Kim Lee ", groups: ["family"] })).toEqual({
      id: "kim",
      name: "Kim Lee",
      role: "member",
      groups: ["family"],
      requireTwoFactor: false,
      invite: true,
    });
    expect(newAccountPayload({ ...BLANK_ACCOUNT, id: "kim", access: "password", password: "kim-secret-12345", mustChangePassword: false })).toEqual({
      id: "kim",
      name: "",
      role: "member",
      groups: [],
      requireTwoFactor: false,
      password: "kim-secret-12345",
      mustChangePassword: false,
    });
  });
});

describe("groups and links", () => {
  const group = { id: "family", members: ["sam"], boards: 1, apps: 2, bookmarks: 0, only: 1 };

  it("says what is shared with a group", () => {
    expect(sharedText(group)).toBe("1 board, 2 apps");
    expect(sharedText({ ...group, boards: 0, apps: 0 })).toBeNull();
  });

  it("says what removing a group does", () => {
    expect(groupRemovalEffects(group)).toBe("1 account leaves it. 1 item shared with this group alone becomes visible to admins only. 2 items shared with others too stay with them.");
    expect(groupRemovalEffects({ ...group, members: ["a", "b"], only: 3 })).toBe(
      "2 accounts leave it. 3 items shared with this group alone become visible to admins only."
    );
    // One board, shared with somebody else too: it said nothing was.
    expect(groupRemovalEffects({ ...group, members: [], apps: 0, only: 0 })).toBe("1 item shared with others too stays with them.");
    expect(groupRemovalEffects({ ...group, members: [], boards: 0, apps: 0, only: 0 })).toBe("Nobody is in it and nothing is shared with it.");
  });

  it("says how long a link has left", () => {
    const now = 1_000_000;
    expect(expiresIn(now + 72 * 3_600_000, now)).toBe("3 days");
    expect(expiresIn(now + 20 * 3_600_000, now)).toBe("20 hours");
    expect(expiresIn(now + 30 * 60_000, now)).toBe("under an hour");
    expect(expiresIn(now - 1, now)).toBe("under an hour");
  });
});
