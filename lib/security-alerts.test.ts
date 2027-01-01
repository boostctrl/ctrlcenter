import { describe, it, expect } from "vitest";
import { CODES_LOCKED, CONFIRM_GUESSING, notificationDue, securityNotification, ACCOUNT_LOCKED, SESSION_GUESSING } from "./security-alerts";
import type { SecurityEvent } from "./security-events";

const at = Date.UTC(2026, 9, 11, 12, 0);
const ev = (over: Partial<SecurityEvent>): SecurityEvent => ({
  at,
  kind: "signin.ok",
  ip: "203.0.113.9",
  userAgent: "Chrome on macOS",
  ...over,
});

describe("securityNotification (#368)", () => {
  it("notifies a sign-in from a new address, not a known one", () => {
    expect(securityNotification(ev({ newAddress: false }))).toBeNull();
    const n = securityNotification(ev({ newAddress: true }));
    expect(n?.title).toMatch(/new address/);
    expect(n?.body).toContain("203.0.113.9");
    expect(n?.body).toContain("Chrome on macOS");
  });

  it("notifies the account-shaping events and the lockout", () => {
    expect(securityNotification(ev({ kind: "signin.locked" }))?.title).toMatch(/locked/);
    expect(securityNotification(ev({ kind: "totp.disabled" }))?.title).toMatch(/turned off/);
    // The Security page said "the second factor changing", and turning it on
    // told nobody.
    expect(securityNotification(ev({ kind: "totp.enabled", account: "sam" }))).toMatchObject({ title: "Two-factor authentication turned on", body: expect.stringMatching(/for "sam" .*takes a code/) });
    expect(securityNotification(ev({ kind: "password.changed" }))?.title).toMatch(/password changed/i);
    const actions = securityNotification(ev({ kind: "actions.enabled", account: "ada", detail: "qBittorrent" }));
    expect([actions?.title, actions?.body]).toEqual(["qBittorrent: dashboard actions turned on", expect.stringMatching(/^The account "ada" turned them on from /)]);
    expect(securityNotification(ev({ kind: "channel.changed", detail: "Phone" }))?.body).toContain("Phone");
  });

  // Each takes one confirmation, and leaves whoever did it a way back in.
  it("tells of an export with secrets, and of a new passkey", () => {
    const out = securityNotification(ev({ kind: "export.secrets", account: "ada" }));
    expect(out?.title).toBe("Setup exported with its secrets");
    expect(out?.body).toMatch(/^The account "ada" exported .* from 203\.0\.113\.9/);
    const key = securityNotification(ev({ kind: "passkey.added", account: "ada", detail: "Phone" }));
    expect(key?.title).toBe("Passkey added");
    expect(key?.body).toMatch(/^A passkey was added to the account "ada" from 203\.0\.113\.9/);
    // Its name is anybody's words, a web address among them.
    expect(key?.body).not.toContain("Phone");
  });

  it("tells of a backup imported, with what came with it, and of an earlier version put back", () => {
    const file = securityNotification(ev({ kind: "config.imported", account: "ada", detail: "added Rae (admin)" }));
    expect([file?.title, file?.body]).toEqual(["Backup imported", expect.stringMatching(/^The account "ada" imported a backup from 203\.0\.113\.9, in place of the site's setup: added Rae \(admin\)\. /)]);
    expect(securityNotification(ev({ kind: "config.imported", detail: "" }))?.body).toContain("the site's setup. If");
    const back = securityNotification(ev({ kind: "copy.restored", account: "ada", detail: "from Dec 28, kept before an import" }));
    expect(back?.body).toMatch(/^The account "ada" went back to an earlier version of the site's setup from 203\.0\.113\.9: the one from Dec 28, kept before an import\. /);
    // Each time, though it's the same again.
    const again = ev({ kind: "config.imported", account: "ada", detail: "" });
    expect([notificationDue(again, at), notificationDue(again, at + 1000)]).toEqual([true, true]);
  });

  it("stays quiet for routine entries", () => {
    for (const kind of ["signin.fail", "signout", "session.ended", "reauth.ok", "action"] as const) {
      expect(securityNotification(ev({ kind })), kind).toBeNull();
    }
  });

  it("says when the address is one of Cloudflare's servers, and how to see the visitor's (#675)", () => {
    const n = securityNotification(ev({ kind: "session.moved", ip: "172.70.4.5", detail: "signed in from 192.168.7.20" }));
    expect(n?.body).toContain("through Cloudflare (its server 172.70.4.5; set TRUSTED_PROXIES=cloudflare");
    expect(securityNotification(ev({ newAddress: true }))?.body).not.toContain("Cloudflare");
  });

  it("never includes a secret and copes with an unknown address", () => {
    const n = securityNotification(ev({ newAddress: true, ip: null, userAgent: "" }));
    expect(n?.body).toContain("unknown address");
    expect(n?.body).toContain("unknown browser");
  });
});

describe("notification pacing (#392)", () => {
  it("sends one notice of a kind every ten minutes, but every new-address sign-in", () => {
    const t = Date.now();
    expect(notificationDue(ev({ kind: "signin.locked" }), t)).toBe(true);
    expect(notificationDue(ev({ kind: "signin.locked", ip: "198.51.100.4" }), t + 1000)).toBe(false);
    // The wrong-code pause is its own notice.
    expect(notificationDue(ev({ kind: "signin.locked", detail: CODES_LOCKED }), t + 2000)).toBe(true);
    expect(notificationDue(ev({ kind: "signin.locked" }), t + 11 * 60_000)).toBe(true);
    expect(notificationDue(ev({ newAddress: true }), t + 3000)).toBe(true);
    expect(notificationDue(ev({ newAddress: true, ip: "198.51.100.4" }), t + 4000)).toBe(true);
  });

  // One person's own can't stand in for another's.
  it("paces what's done to one's own account per account, whatever a passkey is called", () => {
    const t = Date.now() + 4 * 60 * 60_000;
    for (const kind of ["passkey.added", "export.secrets", "totp.codes", "totp.enabled", "totp.disabled", "password.changed"] as const) {
      expect(notificationDue(ev({ kind, account: "sam", detail: "Phone" }), t), kind).toBe(true);
      expect(notificationDue(ev({ kind, account: "ada", detail: "Phone" }), t + 1000), kind).toBe(true);
      expect(notificationDue(ev({ kind, account: "sam", detail: "Phone" }), t + 2000), kind).toBe(false);
    }
    expect(notificationDue(ev({ kind: "passkey.added", account: "sam", detail: "Laptop" }), t + 3000)).toBe(false);
  });

  // Only a session of the account can run one out where it's signed in.
  it("paces a signed-in session's running out of guesses per account", () => {
    const t = Date.now() + 2 * 60 * 60_000;
    const out = (account: string) => ev({ kind: "signin.locked", account, detail: SESSION_GUESSING });
    expect(notificationDue(out("sam"), t)).toBe(true);
    expect(notificationDue(out("sam"), t + 1000)).toBe(false);
    expect(notificationDue(out("tia"), t + 2000)).toBe(true);
  });

  // A used link is paced per account (#616); a failed sign-in, whose account
  // a stranger can name, is not.
  it("paces a used link per account, and other notices per kind", () => {
    const t = Date.now() + 60 * 60_000;
    expect(notificationDue(ev({ kind: "invite.used", account: "sam", detail: "reset" }), t)).toBe(true);
    expect(notificationDue(ev({ kind: "invite.used", account: "sam", detail: "reset" }), t + 1000)).toBe(false);
    expect(notificationDue(ev({ kind: "invite.used", account: "tia", detail: "reset" }), t + 2000)).toBe(true);
    expect(notificationDue(ev({ kind: "signin.locked", account: "sam" }), t + 3000)).toBe(true);
    expect(notificationDue(ev({ kind: "signin.locked", account: "tia" }), t + 4000)).toBe(false);
  });

  // Only someone signed in as the account can type one there: not "nothing got in".
  it("says when the guesses came from a session signed in as the account", () => {
    const n = securityNotification(ev({ kind: "signin.locked", account: "sam", detail: SESSION_GUESSING }));
    expect(n?.body).toMatch(/by someone signed in as it/);
    expect(n?.body).toMatch(/sign out everywhere else and change the password/);
    expect(n?.body).not.toMatch(/nothing got in/);
  });

  it("says when wrong codes ended a session, for each account", () => {
    const ended = (account: string) => ev({ kind: "signin.locked", account, detail: CONFIRM_GUESSING });
    const n = securityNotification(ended("sam"));
    expect(n?.title).toBe("A session was ended after repeated wrong codes");
    expect(n?.body).toMatch(/for "sam".*where someone already signed in to that account was asked to confirm.*That session was ended/);
    const t = Date.now() + 86_400_000;
    expect([notificationDue(ended("sam"), t), notificationDue(ended("sam"), t + 1000), notificationDue(ended("ada"), t + 1000)]).toEqual([true, false, true]);
  });

  it("says when it was the codes that ran out, not one address's passwords", () => {
    const n = securityNotification(ev({ kind: "signin.locked", detail: CODES_LOCKED }));
    expect(n?.title).toMatch(/codes paused/);
    expect(n?.body).toMatch(/has the password/);
    expect(n?.body).toContain("203.0.113.9");
  });
});

describe("the account in a notification (#423)", () => {
  const base = { at: 1, ip: "203.0.113.9", userAgent: "Firefox" } as const;
  it("names the account that signed in, changed its password or had its guesses refused", () => {
    const signin = securityNotification({ ...base, kind: "signin.ok", newAddress: true, account: "sam" });
    expect(signin?.title).toBe("Sign-in from a new address");
    expect(signin?.body).toMatch(/^The account "sam" signed in/);
    const changed = securityNotification({ ...base, kind: "password.changed", account: "sam" });
    expect(changed?.body).toMatch(/password of "sam" was changed/);
    expect(changed?.body).toMatch(/session of that account/);
    const refused = securityNotification({ ...base, kind: "signin.locked", detail: ACCOUNT_LOCKED, account: "sam" });
    expect(refused?.title).toMatch(/guesses for an account refused/);
    expect(refused?.body).toMatch(/for "sam", the last of them .* at sign-in/);
    expect(refused?.body).toMatch(/right password still signs in/);
    // One budget for every form a password is typed in, so some may have come
    // from someone signed in: it doesn't say otherwise.
    expect(refused?.body).not.toMatch(/many addresses|nothing got in/);
  });
  it("reads an entry 3.0 wrote, which names no account, as the admin's", () => {
    const signin = securityNotification({ ...base, kind: "signin.ok", newAddress: true });
    expect(signin?.body).toMatch(/^Someone signed in/);
    const off = securityNotification({ ...base, kind: "totp.disabled" });
    expect(off?.body).toMatch(/second factor of the admin was turned off/);
    // An admin turning off someone else's: it had the admin's as turned off.
    const theirs = securityNotification({ ...base, kind: "totp.disabled", account: "ada", detail: "for sam" });
    expect(theirs?.body).toMatch(/^The account "ada" turned off the second factor of "sam" /);
  });
  // #915: they get past the second factor, so making them is worth a word.
  it("says new recovery codes were made, and what to do if nobody expected it", () => {
    const made = securityNotification({ ...base, kind: "totp.codes" });
    expect(made?.title).toBe("New recovery codes made");
    expect(made?.body).toMatch(/old ones no longer work.*sign it out everywhere/);
  });
});
