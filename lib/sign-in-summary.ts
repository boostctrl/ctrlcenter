// How an account signs in, in a few words: for its own account page and for
// the admin's list of accounts. Plain functions, shared by the server and
// the client.
//
// A passkey is a strong way in on its own (#537), but not a second factor
// for the password: a password sign-in asks for a code only when the
// authenticator app is on (lib/credentials.ts). Where an admin requires
// two-factor, a password sign-in is held to the account page until one is
// made with the passkey (#575), so there the passkey counts; elsewhere the
// password still signs in alone, and the summary says so (#620).

const passkeyCount = (n: number) => (n === 1 ? "a passkey" : `${n} passkeys`);

// What the account has for a second factor.
export function secondFactorSummary(authenticator: boolean, passkeys: number, required = false): { text: string; on: boolean } {
  if (authenticator) {
    return { text: `Two-factor on: authenticator app${passkeys > 0 ? `, and ${passkeyCount(passkeys)}` : ""}`, on: true };
  }
  if (passkeys > 0) {
    return required
      ? { text: `Two-factor on: ${passkeyCount(passkeys)}`, on: true }
      : { text: `Two-factor off: ${passkeyCount(passkeys)}, but the password still signs in alone`, on: false };
  }
  return { text: "Two-factor off", on: false };
}

export type SignInFacts = {
  enabled: boolean;
  totp: boolean;
  passkeys: number;
  requireTwoFactor: boolean;
  // Whether it has a password at all: one made with an invite has none
  // until its link is used (#579).
  hasPassword: boolean;
  // A one-time link waiting to be used.
  invite: { purpose: "invite" | "reset" } | null;
};

// One line for an account's row. `warn` marks what needs someone to act.
export function signInLine(a: SignInFacts): { text: string; warn: boolean } {
  if (!a.enabled) return { text: "Disabled", warn: true };
  if (!a.hasPassword && a.passkeys === 0) {
    return a.invite ? { text: "Invite not used yet", warn: false } : { text: "No way to sign in: send an invite link", warn: true };
  }
  const second = [a.totp ? "Authenticator" : null, a.passkeys === 1 ? "1 passkey" : a.passkeys > 1 ? `${a.passkeys} passkeys` : null].filter(Boolean);
  if (second.length === 0) {
    return a.requireTwoFactor ? { text: "Two-factor required, not set up", warn: true } : { text: "Password only", warn: false };
  }
  const tail = [a.requireTwoFactor ? "required" : null, a.invite ? "reset link sent" : null].filter(Boolean);
  return { text: [second.join(" and "), ...tail].join(" · "), warn: false };
}
