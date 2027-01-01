import { sendNotification, sendNotificationNow } from "./alerts";
import { readConfigInternal } from "./config";
import { log, errorReason } from "./log";
import { isCloudflareAddress } from "./rate-limit";
import type { Settings } from "./schema";
import type { SecurityEvent } from "./security-events";
import { globalSingleton } from "./singleton";
import type { WebhookNotification } from "./webhooks";

// Security notifications (#368): the audit-log entries an admin would want
// to hear about at once, sent through the alert channels that take them
// (each channel's "Security" switch). A sign-in from a new address, the
// login throttle tripping, the second factor turned off, the password
// changed, dashboard actions turned on — the signs of a session or password
// in the wrong hands, or of the account being reshaped.

// Where an event came from. Behind Cloudflare, until TRUSTED_PROXIES names
// it, the address is one of Cloudflare's servers, and the message says so
// (#675).
const where = (e: SecurityEvent) =>
  !e.ip
    ? "from an unknown address"
    : isCloudflareAddress(e.ip)
      ? `through Cloudflare (its server ${e.ip}; set TRUSTED_PROXIES=cloudflare to see the visitor's own address)`
      : `from ${e.ip}`;

// The detail a `signin.locked` entry carries when it was the shared
// wrong-code budget that ran out, not one address's password attempts.
export const CODES_LOCKED = "authentication codes";
// The detail a `signin.locked` entry carries when one account's wrong-
// password budget ran out at sign-in (#423). The budget is one for every
// guess at that account's password, whatever address or form it came from,
// so this says where the last was and nothing of the ones before.
export const ACCOUNT_LOCKED = "account";
// And when it ran out where only someone signed in as it can type one: the
// password change or the confirmation that it's them (#423).
export const SESSION_GUESSING = "signed-in session";
// Or of authentication codes, there (lib/confirm-code.ts).
export const CONFIRM_GUESSING = "authentication codes in a signed-in session";

// At most one notification of each kind every ten minutes (#392). The lockout
// notice can be provoked from any address without knowing the password, so a
// run through many addresses would otherwise flood the channels; the audit
// log still has every entry. A sign-in from a new address is exempt: each is
// a distinct fact worth hearing about, and it takes the password to cause one.
const NOTIFY_COOLDOWN_MS = 10 * 60 * 1000;
// What only somebody signed in as an account can do, and to that account
// alone: each account's is its own fact, however soon after another's.
const OWN_KINDS: SecurityEvent["kind"][] = ["invite.used", "password.changed", "totp.enabled", "totp.disabled", "totp.codes", "passkey.added", "export.secrets"];
// And what an admin who confirmed it's them does to the whole site, now and
// then: each counts, like the last or not.
const WHOLE_SITE: SecurityEvent["kind"][] = ["config.imported", "copy.restored"];
const lastNotified = globalSingleton(
  "__ctrlcenterSecurityNotified",
  () => new Map<string, number>()
);
export function notificationDue(e: SecurityEvent, now = Date.now()): boolean {
  if (e.kind === "signin.ok" || WHOLE_SITE.includes(e.kind)) return true;
  // A used link counts per account (#616), as what's done to one's own does,
  // and a signed-in session's running out of guesses: only a session of that
  // account can cause one. Elsewhere the account can be whatever a stranger
  // typed, so it stays out.
  const perAccount = OWN_KINDS.includes(e.kind) || (e.kind === "signin.locked" && (e.detail === SESSION_GUESSING || e.detail === CONFIRM_GUESSING));
  const who = perAccount ? `:${e.account ?? ""}` : "";
  // A passkey's name is whatever was typed: one after another is one notice.
  const key = `${e.kind}${who}:${e.kind === "passkey.added" ? "" : (e.detail ?? "")}`;
  const last = lastNotified.get(key);
  if (last !== undefined && now - last < NOTIFY_COOLDOWN_MS) return false;
  lastNotified.set(key, now);
  return true;
}

// The message for an event, or null for the ones that don't warrant one.
export function securityNotification(e: SecurityEvent): WebhookNotification | null {
  // The account the entry names (#423); an entry 3.0 wrote names none.
  const who = e.account ? `The account "${e.account}"` : "Someone";
  const whose = e.account ? `"${e.account}"` : "the admin";
  switch (e.kind) {
    case "signin.ok":
      if (!e.newAddress) return null;
      return {
        title: "Sign-in from a new address",
        body: `${who} signed in to the admin portal ${where(e)} with ${e.userAgent || "an unknown browser"}. If that wasn't you, sign out everywhere else and change the password, under My account.`,
      };
    case "session.moved":
      return {
        title: "Session used from a new address",
        body: `A session of ${whose} that ${e.detail ?? "signed in elsewhere"} was just used ${where(e)} with ${e.userAgent || "an unknown browser"}. If that wasn't you, sign out everywhere else and change the password, under My account.`,
      };
    case "signin.locked":
      if (e.detail === CODES_LOCKED) {
        return {
          title: "Two-factor codes paused after repeated failures",
          body: `Too many wrong authentication codes were tried for ${whose}, most recently ${where(e)}. Whoever is trying has the password: codes are paused for a while, and none got through. If that wasn't you, sign out everywhere else and change the password, under My account.`,
        };
      }
      if (e.detail === CONFIRM_GUESSING) {
        return {
          title: "A session was ended after repeated wrong codes",
          body: `Too many wrong authentication codes were tried for ${whose}, the last of them ${where(e)}, where someone already signed in to that account was asked to confirm it's them. That session was ended. If that wasn't you, sign out everywhere else and change the password, under My account.`,
        };
      }
      if (e.detail === SESSION_GUESSING) {
        return {
          title: "Password guesses for an account refused after repeated failures",
          body: `Too many wrong passwords were tried for ${whose}, the last of them ${where(e)} by someone signed in as it, changing the password or confirming it's them. Further wrong guesses for it are refused for a while. If that wasn't you, sign out everywhere else and change the password, under My account.`,
        };
      }
      if (e.detail === ACCOUNT_LOCKED) {
        return {
          title: "Password guesses for an account refused after repeated failures",
          body: `Too many wrong passwords were tried for ${whose}, the last of them ${where(e)} at sign-in. Further wrong guesses for it are refused for a while; the right password still signs in.`,
        };
      }
      return {
        title: "Login locked after repeated failures",
        body: `Too many wrong passwords ${where(e)}; that address is locked out for a while. Nothing got in.`,
      };
    // The Security page has said so since #368.
    case "totp.enabled":
      return {
        title: "Two-factor authentication turned on",
        body: `Two-factor was turned on for ${whose} ${where(e)}: signing in takes a code from the authenticator it was set up with. That account's other sessions were signed out. If nobody expected that, another admin can turn it off under Admin → People and reset the password. For an only admin, the documentation's troubleshooting page has what to do, under "I lost my authenticator".`,
      };
    case "totp.disabled": {
      // By an admin, for somebody else: the entry is the admin's, and its
      // detail has whose it was ("for sam").
      const theirs = /^for (\S+)$/.exec(e.detail ?? "")?.[1];
      return {
        title: "Two-factor authentication turned off",
        body: `${theirs ? `${who} turned off the second factor of "${theirs}"` : `The second factor of ${whose} was turned off`} ${where(e)}: signing in no longer takes a code. If nobody expected that, change that account's password and sign it out everywhere.`,
      };
    }
    case "totp.codes":
      return {
        title: "New recovery codes made",
        body: `New two-factor recovery codes for ${whose} were made ${where(e)}. The old ones no longer work. If nobody expected that, change that account's password and sign it out everywhere.`,
      };
    // Either is a way back in for whoever did it, and takes one code or a
    // password (#915): heard of the moment it happens.
    case "export.secrets":
      return {
        title: "Setup exported with its secrets",
        body: `${who} exported the whole setup with its secrets ${where(e)}: the integrations' credentials, and each account's password hash and two-factor secret. If nobody expected that, change those, and the password under My account, and sign out everywhere else.`,
      };
    case "passkey.added":
      return {
        title: "Passkey added",
        // Not its name, which is whoever added it's own words. Admin →
        // Security has that.
        body: `A passkey was added to ${e.account ? `the account "${e.account}"` : "the admin's account"} ${where(e)}. It signs in without the password. If nobody expected that, remove it, change that account's password and sign it out everywhere.`,
      };
    case "password.changed":
      return {
        title: "Password changed",
        body: `The password of ${whose} was changed ${where(e)}. Every other session of that account was signed out.`,
      };
    case "account.created":
      return {
        title: "Account added",
        body: `${who} added the account ${e.detail ?? "(unnamed)"} ${where(e)}.`,
      };
    case "account.deleted":
      return {
        title: "Account removed",
        body: `${who} removed the account ${e.detail ?? "(unnamed)"} ${where(e)}. Its sessions were signed out.`,
      };
    case "password.reset":
      return {
        title: "Password reset for an account",
        body: `${who} reset the password of ${e.detail ?? "an account"} ${where(e)}. That account's sessions were signed out, and it must choose a new password at its next sign-in.`,
      };
    case "invite.created":
      return {
        title: "One-time sign-in link made",
        body: `${who} made a one-time link for ${e.detail ?? "an account"} ${where(e)}. Whoever opens it can choose that account's password, once, within 72 hours.`,
      };
    case "invite.used":
      return {
        title: "Password chosen from a one-time link",
        body: `The password of ${whose} was chosen from a one-time link ${where(e)}. Its other sessions were signed out. If nobody expected that, reset the password and check who was sent the link.`,
      };
    case "actions.enabled":
      return {
        // Which one is in the title: a phone shows that much and no more.
        title: e.detail ? `${e.detail}: dashboard actions turned on` : "Dashboard actions turned on",
        // Who did it, as the other notices say, where it said the title again.
        body: `${who} turned them on ${where(e)}. If nobody expected that, turn them off under Admin → Integrations, and change that account's password.`,
      };
    case "channel.changed":
      return {
        title: "Alert channel changed",
        body: `${who} changed the alert channels ${where(e)}: ${e.detail ?? "one of them"}. If that wasn't you, check Admin → Alerts, then sign out everywhere else and change the password, under My account.`,
      };
    // Either can change most of the site at once. The detail of an import is
    // what came with it: accounts, permissions, ways to sign in.
    case "config.imported":
      return {
        title: "Backup imported",
        body: `${who} imported a backup ${where(e)}, in place of the site's setup${e.detail ? `: ${e.detail}` : ""}. If nobody expected that, go back to the version before it under Admin → Backup, and change that account's password.`,
      };
    case "copy.restored":
      return {
        title: "Went back to an earlier version of the setup",
        body: `${who} went back to an earlier version of the site's setup ${where(e)}${e.detail ? `: the one ${e.detail}` : ""}. If nobody expected that, go back to the version before it under Admin → Backup, and change that account's password.`,
      };
    default:
      return null;
  }
}

// Send the event's notification, if it has one, to the channels that take
// security events. Best-effort and detached: a slow channel must never hold
// up a sign-in.
// `before`: the channels as they were before a save changed them, to send it
// through at once, whatever their quiet hours, in place of the ones stored now.
export function notifySecurityEvent(e: SecurityEvent, before?: Settings["alerts"]): void {
  const content = securityNotification(e);
  if (!content || !notificationDue(e)) return;
  void (async () => {
    try {
      const { settings } = await readConfigInternal();
      const ctx = { at: e.at, timeZone: settings.timezone, timeFormat: settings.timeFormat, siteTitle: settings.title };
      if (before) {
        const failed = (await sendNotificationNow(before, content, ctx, (ch) => ch.onSecurity, settings.alerts.channels)).filter((r) => !r.ok);
        if (failed.length > 0) log.warn("security notification failed", { reason: failed.map((r) => r.detail).join("; ") });
        return;
      }
      await sendNotification(settings.alerts, content, ctx, (ch) => ch.onSecurity, "security");
    } catch (err) {
      log.warn("security notification failed", { reason: errorReason(err) });
    }
  })();
}
